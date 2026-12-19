<script setup lang="ts">
/**
 * 文字识别（OCR）面板：识别当前页的手写内容、磁盘图片或剪贴板图片，
 * 识别结果保存在这一页（可手动修正、复制），跨重启仍然保留。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { CopyDocument, Monitor, Picture, Scissor } from '@element-plus/icons-vue'
import type { WhiteboardBoard } from '@shared/types'
import type { OcrResult } from '@shared/ipc'
import { OCR_TEXT_MAX } from '@shared/ocr'
import { unwrap, getApi, plain } from '@renderer/api'
import { useSettingsStore } from '@renderer/stores/settings'
import { dayjs } from '@renderer/utils/date'

const props = defineProps<{
  board: WhiteboardBoard | null
  /** 全部科目页：用于把各科 OCR 文字汇总到同一块白板 */
  allBoards?: WhiteboardBoard[]
  /** 当前页面标识；切换页面后清掉上一页的本地临时引用 */
  pageKey?: string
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
watch([() => props.pageKey, () => props.board], ([pageKey, board], [oldPageKey]) => {
  if (pageKey !== oldPageKey || board) localBoard.value = null
})
const boardList = computed(() => {
  if (props.allBoards?.length) return props.allBoards
  return currentBoard.value ? [currentBoard.value] : []
})
const hasAnyText = computed(() => boardList.value.some((item) => item.ocrText.trim()))
const overlayActive = computed(() =>
  boardList.value.some((item) => item.ocrOverlay && item.ocrText.trim())
)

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
  const overlayWasActive = overlayActive.value
  const now = new Date().toISOString()
  board.ocrText = text.slice(0, OCR_TEXT_MAX)
  board.ocrUpdatedAt = now
  board.updatedAt = now
  if (!board.ocrText.trim()) {
    board.ocrOverlay = false
    clearOverlayIfNoText()
  } else if (overlayWasActive) {
    board.ocrOverlay = true
  }
  emit('change')
  return true
}

function clearOverlayIfNoText(): void {
  if (boardList.value.some((item) => item.ocrText.trim())) return
  for (const item of boardList.value) item.ocrOverlay = false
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
    // 笔画来自 Pinia 的响应式数组（Vue Proxy），必须先转成普通对象再走 IPC，
    // 否则结构化克隆会抛出 “An object could not be cloned.”
    const strokes = plain(currentBoard.value?.strokes ?? [])
    const result = await unwrap(getApi().ocrRecognizeBoard({ image: dataUrl, strokes }))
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
  if (!board.ocrText.trim()) {
    board.ocrOverlay = false
    clearOverlayIfNoText()
  }
  emit('change')
}

/** 把所有科目的 OCR 文字汇总成文字层覆盖到白板，并隐藏当前页笔迹；再次点击取消覆盖 */
function toggleOverlay(): void {
  if (!hasAnyText.value) return
  const next = !overlayActive.value
  const now = new Date().toISOString()
  for (const board of boardList.value) {
    board.ocrOverlay = next
    board.updatedAt = now
  }
  emit('change')
  notice.value = next
    ? '已覆盖到白板，已汇总全部科目，白板笔迹已自动隐藏'
    : '已取消白板覆盖，已恢复手写笔迹'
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
  board.ocrOverlay = false
  clearOverlayIfNoText()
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

    <button
      type="button"
      class="ocr-overlay-btn"
      :class="{ active: overlayActive }"
      :disabled="!hasAnyText || busy"
      :aria-pressed="overlayActive"
      :title="
        overlayActive
          ? '取消白板上的 OCR 文字覆盖层并恢复手写笔迹'
          : '把所有科目的 OCR 文字汇总到白板画布上并隐藏笔迹'
      "
      @click="toggleOverlay"
    >
      <Monitor />
      <span>{{ overlayActive ? '取消白板覆盖' : '覆盖到白板' }}</span>
    </button>
    <p class="ocr-overlay-note">覆盖时会汇总所有科目的识别文字，并自动隐藏白板笔迹</p>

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
      <span v-else-if="notice" class="ocr-status is-ok">{{ notice }}</span>
    </footer>
    <p v-if="error && !busy" class="ocr-error" role="alert">{{ error }}</p>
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
.ocr-overlay-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  flex: none;
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--drawer-accent);
  border-radius: 6px;
  background: transparent;
  color: var(--drawer-accent-ink);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background 0.15s ease,
    color 0.15s ease;
}
.ocr-overlay-btn svg {
  width: 14px;
  height: 14px;
}
.ocr-overlay-btn:hover:not(:disabled) {
  background: var(--drawer-accent-soft);
}
.ocr-overlay-btn.active {
  background: var(--drawer-accent);
  color: #ffffff;
}
.ocr-overlay-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.ocr-overlay-btn:focus-visible {
  outline: 2px solid var(--drawer-accent);
  outline-offset: 2px;
}
.ocr-overlay-note {
  flex: none;
  margin: -2px 0 0;
  color: var(--drawer-muted);
  font-size: 10px;
  line-height: 1.4;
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
.ocr-status.is-ok {
  color: var(--drawer-accent-ink);
}
/* 错误完整显示（不截断）并可选中复制，便于定位问题 */
.ocr-error {
  flex: none;
  max-height: 96px;
  margin: 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(229, 72, 77, 0.08);
  color: #e5484d;
  font-size: 11px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-y: auto;
  user-select: text;
}
@media (max-width: 1100px) {
  .ocr-panel {
    width: 240px;
  }
}
</style>
