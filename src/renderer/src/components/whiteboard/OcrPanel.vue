<script setup lang="ts">
/**
 * 文字识别（OCR）面板：识别当前页的手写内容、磁盘图片或剪贴板图片，
 * 识别结果保存在这一页（可手动修正、复制），跨重启仍然保留。
 */
import { computed, onBeforeUnmount, ref } from 'vue'
import { CopyDocument, Picture, Scissor } from '@element-plus/icons-vue'
import type { WhiteboardBoard } from '@shared/types'
import type { OcrResult } from '@shared/ipc'
import { OCR_TEXT_MAX } from '@shared/ocr'
import { unwrap, getApi } from '@renderer/api'
import { useSettingsStore } from '@renderer/stores/settings'
import { dayjs } from '@renderer/utils/date'

const props = defineProps<{
  board: WhiteboardBoard | null
  snapshot: () => string | null
  ensureBoard: () => WhiteboardBoard | null
}>()
const emit = defineEmits<{ change: [] }>()

const settingsStore = useSettingsStore()
const settings = computed(() => settingsStore.settings)
const runtime = computed(() => settingsStore.runtime)

/** 本页刚刚创建（父组件尚未拿到新 prop）时先记在这里 */
const localBoard = ref<WhiteboardBoard | null>(null)
const currentBoard = computed(() => props.board ?? localBoard.value)

const busy = ref(false)
const error = ref('')
const notice = ref('')
const textArmed = ref(false)
let textTimer: ReturnType<typeof setTimeout> | null = null

function ensureCurrentBoard(): WhiteboardBoard | null {
  if (props.board) return props.board
  if (!localBoard.value) localBoard.value = props.ensureBoard()
  return localBoard.value
}

const engineLabel = computed(() => {
  if (settings.value.ocrEngine === 'custom') return '自定义接口'
  return runtime.value?.ocr.handwriting.supported ? '系统手写识别' : '系统 OCR'
})
const available = computed(() => {
  if (settings.value.ocrEngine === 'custom') return Boolean(settings.value.ocrEndpoint.trim())
  return Boolean(runtime.value?.ocr.supported || runtime.value?.ocr.handwriting.supported)
})
const unavailableReason = computed(() => {
  if (settings.value.ocrEngine === 'custom') {
    return '还没有配置 OCR 接口，可在“个性化设置 → 文字识别”中填写'
  }
  const info = runtime.value?.ocr
  if (!info) return '正在检测系统识别能力…'
  const reasons = [info.reason, info.handwriting.reason].filter((item): item is string =>
    Boolean(item)
  )
  return reasons.join('；') || '系统识别不可用'
})

/** 重新检测系统 OCR / 手写识别（启动时检测失败可以手动重试） */
function refreshCapability(): void {
  void run(async () => {
    const info = await unwrap(getApi().refreshOcr())
    notice.value = info.handwriting.supported
      ? '已检测到 Windows 手写识别'
      : '没有检测到可用的手写识别器'
  })
}

function applyResult(text: string): boolean {
  const board = ensureCurrentBoard()
  if (!board) return false
  const now = new Date().toISOString()
  board.ocrText = text.slice(0, OCR_TEXT_MAX)
  board.ocrUpdatedAt = now
  board.updatedAt = now
  emit('change')
  return true
}

async function run(task: () => Promise<void>): Promise<void> {
  if (busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await task()
  } catch (err) {
    error.value = (err as Error).message
  } finally {
    busy.value = false
  }
}

function methodLabel(result: OcrResult): string {
  if (result.method === 'handwriting') return '手写识别'
  if (result.method === 'image') return '图片识别'
  return '自定义接口'
}

function recognizePage(): void {
  void run(async () => {
    const dataUrl = props.snapshot()
    if (!dataUrl) {
      error.value = '这一页还没有手写内容，先写点东西再识别'
      return
    }
    const result = await unwrap(
      getApi().ocrRecognizeBoard({
        image: dataUrl,
        strokes: currentBoard.value?.strokes ?? []
      })
    )
    if (applyResult(result.text)) {
      notice.value = `已识别 ${result.text.length} 个字（${methodLabel(result)}）`
    }
  })
}

function recognizeFile(): void {
  void run(async () => {
    const result = await unwrap(getApi().ocrRecognizeFile())
    if (result.canceled) return
    if (applyResult(result.text)) {
      notice.value = `已识别「${result.fileName}」，共 ${result.text.length} 个字`
    }
  })
}

function recognizeClipboard(): void {
  void run(async () => {
    const result = await unwrap(getApi().ocrRecognizeClipboard())
    if (applyResult(result.text)) notice.value = `已识别剪贴板图片，共 ${result.text.length} 个字`
  })
}

function onInput(event: Event): void {
  const board = ensureCurrentBoard()
  if (!board) return
  board.ocrText = (event.target as HTMLTextAreaElement).value.slice(0, OCR_TEXT_MAX)
  emit('change')
}

function copy(): void {
  const text = currentBoard.value?.ocrText ?? ''
  if (!text) return
  void run(async () => {
    await unwrap(getApi().copyText(text))
    notice.value = '已复制到剪贴板'
  })
}

/** 清除文字同样需要点两下，避免误删 */
function clearText(): void {
  const board = currentBoard.value
  if (!board?.ocrText) return
  if (!textArmed.value) {
    textArmed.value = true
    if (textTimer) clearTimeout(textTimer)
    textTimer = setTimeout(() => (textArmed.value = false), 4000)
    return
  }
  if (textTimer) clearTimeout(textTimer)
  textTimer = null
  textArmed.value = false
  board.ocrText = ''
  board.ocrUpdatedAt = null
  board.updatedAt = new Date().toISOString()
  emit('change')
}

const recognizedAt = computed(() => {
  const value = currentBoard.value?.ocrUpdatedAt
  return value ? `识别于 ${dayjs(value).format('M月D日 HH:mm')}` : '还没有识别结果'
})

onBeforeUnmount(() => {
  if (textTimer) clearTimeout(textTimer)
})
</script>

<template>
  <aside class="ocr-panel">
    <header class="ocr-head">
      <span class="ocr-title">文字识别</span>
      <span class="ocr-engine">{{ engineLabel }}</span>
    </header>

    <p v-if="!available" class="ocr-capability">
      {{ unavailableReason }}
      <button
        v-if="settings.ocrEngine === 'system'"
        type="button"
        class="ocr-link"
        :disabled="busy"
        @click="refreshCapability"
      >
        重新检测
      </button>
    </p>

    <div class="ocr-actions">
      <button
        type="button"
        class="ocr-btn is-primary"
        :disabled="busy || !available"
        @click="recognizePage"
      >
        <Scissor />识别本页
      </button>
      <button type="button" class="ocr-btn" :disabled="busy || !available" @click="recognizeFile">
        <Picture />图片
      </button>
      <button
        type="button"
        class="ocr-btn"
        :disabled="busy || !available"
        @click="recognizeClipboard"
      >
        <CopyDocument />剪贴板
      </button>
    </div>

    <div class="ocr-field">
      <textarea
        class="ocr-text"
        :value="currentBoard?.ocrText ?? ''"
        :maxlength="OCR_TEXT_MAX"
        :disabled="!currentBoard"
        placeholder="识别结果会保存在这一页，可手动修正、复制到其他地方"
        spellcheck="false"
        @input="onInput"
      />
      <div class="ocr-meta">
        <span>{{ recognizedAt }}</span>
        <span class="ocr-count"
          >{{ (currentBoard?.ocrText ?? '').length }} / {{ OCR_TEXT_MAX }}</span
        >
      </div>
    </div>

    <footer class="ocr-foot">
      <button
        type="button"
        class="ocr-link"
        :disabled="!currentBoard?.ocrText || busy"
        @click="copy"
      >
        复制文字
      </button>
      <button
        type="button"
        class="ocr-link is-danger"
        :class="{ armed: textArmed }"
        :disabled="!currentBoard?.ocrText"
        @click="clearText"
      >
        {{ textArmed ? '确认清空文字' : '清空文字' }}
      </button>
      <span v-if="busy" class="ocr-status">识别中…</span>
      <span v-else-if="error" class="ocr-status is-error">{{ error }}</span>
      <span v-else-if="notice" class="ocr-status is-ok">{{ notice }}</span>
    </footer>
  </aside>
</template>

<style scoped>
.ocr-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: none;
  width: 280px;
  min-height: 0;
  padding: 10px;
  border: 1px solid var(--drawer-line);
  border-radius: 10px;
  background: var(--drawer-soft);
  overflow: hidden;
}
.ocr-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex: none;
}
.ocr-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--drawer-ink);
}
.ocr-engine {
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--drawer-accent-soft);
  color: var(--drawer-accent-ink);
  font-size: 11px;
}
.ocr-capability {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: #b07400;
}
.ocr-actions {
  display: flex;
  gap: 6px;
  flex: none;
  flex-wrap: wrap;
}
.ocr-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--drawer-line);
  border-radius: 6px;
  background: transparent;
  color: var(--drawer-ink);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.ocr-btn svg {
  width: 13px;
  height: 13px;
}
.ocr-btn:hover:not(:disabled) {
  background: var(--drawer-hover);
}
.ocr-btn.is-primary {
  border-color: var(--drawer-accent);
  background: var(--drawer-accent-soft);
  color: var(--drawer-accent-ink);
}
.ocr-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.ocr-field {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 60px;
}
.ocr-text {
  flex: 1;
  width: 100%;
  min-height: 0;
  padding: 8px;
  border: 1px solid var(--drawer-line);
  border-radius: 8px;
  background: #ffffff;
  color: #111111;
  font: inherit;
  font-size: 13px;
  line-height: 1.6;
  resize: none;
  user-select: text;
}
.ocr-text:disabled {
  background: var(--drawer-soft);
  color: var(--drawer-muted);
}
.ocr-text:focus {
  outline: 2px solid var(--drawer-accent);
  outline-offset: -1px;
}
.ocr-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 4px;
  font-size: 11px;
  color: var(--drawer-muted);
}
.ocr-count {
  font-variant-numeric: tabular-nums;
}
.ocr-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
  flex-wrap: wrap;
  min-height: 18px;
  font-size: 11px;
}
.ocr-link {
  padding: 0;
  border: none;
  background: none;
  color: var(--drawer-accent-ink);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.ocr-link:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.ocr-link.is-danger {
  color: var(--drawer-muted);
}
.ocr-link.is-danger.armed,
.ocr-link.is-danger:hover:not(:disabled) {
  color: #e5484d;
}
.ocr-status {
  flex: 1;
  min-width: 0;
  color: var(--drawer-muted);
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ocr-status.is-error {
  color: #e5484d;
}
.ocr-status.is-ok {
  color: var(--drawer-accent-ink);
}
@media (max-width: 1100px) {
  .ocr-panel {
    width: 240px;
  }
}
</style>
