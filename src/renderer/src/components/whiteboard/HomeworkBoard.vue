<script setup lang="ts">
/**
 * 一页作业白板 = 手写画布 + OCR 文字面板。
 * 抽屉与管理窗口共用；内容变化后自动保存（防抖），保存状态显示在右上角。
 */
import { computed, onBeforeUnmount, ref } from 'vue'
import type { WhiteboardBoard } from '@shared/types'
import { dayjs } from '@renderer/utils/date'
import { useWhiteboardStore } from '@renderer/stores/whiteboard'
import HomeworkCanvas from './HomeworkCanvas.vue'
import OcrPanel from './OcrPanel.vue'

const props = defineProps<{
  board: WhiteboardBoard | null
  ensureBoard: () => WhiteboardBoard | null
  pageName: string
  /** 初始是否展开 OCR 面板 */
  defaultOcrOpen?: boolean
}>()

const whiteboard = useWhiteboardStore()
const canvasRef = ref<InstanceType<typeof HomeworkCanvas>>()
const ocrOpen = ref(props.defaultOcrOpen ?? true)
const saveError = ref('')
let saveTimer: ReturnType<typeof setTimeout> | null = null

const savedLabel = computed(() => {
  if (whiteboard.saving) return '保存中…'
  if (!whiteboard.savedAt) return '尚未保存'
  return `已保存 ${dayjs(whiteboard.savedAt).format('HH:mm:ss')}`
})

const hasOcrText = computed(() => Boolean(props.board?.ocrText))

function snapshot(): string | null {
  return canvasRef.value?.snapshot() ?? null
}

function scheduleSave(delay = 400): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    void saveNow()
  }, delay)
}

async function saveNow(): Promise<void> {
  saveError.value = ''
  try {
    await whiteboard.save()
  } catch (error) {
    saveError.value = `保存失败：${(error as Error).message}`
  }
}

/**
 * 动笔期间暂停状态回写（store 的 editing 标记），保证正在写的这一笔不被截断。
 * 已经排队的保存照常执行，写完后再保存一次完整的笔画。
 */
function onDrawStart(): void {
  whiteboard.beginEdit()
}

function onDrawEnd(changed: boolean): void {
  whiteboard.endEdit()
  if (changed) scheduleSave()
}

function onChange(): void {
  if (whiteboard.editing) return
  scheduleSave()
}

onBeforeUnmount(() => {
  const wasEditing = whiteboard.editing
  whiteboard.endEdit()
  if (saveTimer || wasEditing) {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    void saveNow()
  }
})
</script>

<template>
  <section class="homework-board">
    <header class="board-head">
      <span class="board-page">{{ pageName || '作业白板' }}</span>
      <span v-if="hasOcrText" class="board-badge">已识别文字</span>
      <button
        type="button"
        class="ocr-toggle"
        :class="{ active: ocrOpen }"
        :aria-pressed="ocrOpen"
        @click="ocrOpen = !ocrOpen"
      >
        {{ ocrOpen ? '收起文字识别' : '文字识别' }}
      </button>
      <span v-if="saveError" class="save-error">{{ saveError }}</span>
      <span class="save-state">{{ savedLabel }}</span>
    </header>

    <div class="board-body">
      <HomeworkCanvas
        ref="canvasRef"
        :board="board"
        :ensure-board="ensureBoard"
        :page-name="pageName"
        @draw-start="onDrawStart"
        @draw-end="onDrawEnd"
        @change="onChange"
      />
      <OcrPanel
        v-if="ocrOpen"
        :board="board"
        :snapshot="snapshot"
        :ensure-board="ensureBoard"
        @change="onChange"
      />
    </div>
  </section>
</template>

<style scoped>
.homework-board {
  /* 抽屉与管理窗口共用的一套局部颜色变量（来自 tokens.css 的主题变量） */
  --drawer-ink: var(--ink);
  --drawer-muted: var(--ink-muted);
  --drawer-line: var(--hairline);
  --drawer-hover: var(--hover);
  --drawer-soft: rgba(127, 127, 127, 0.08);
  --drawer-accent: #2f8f76;
  --drawer-accent-ink: #26725e;
  --drawer-accent-soft: rgba(47, 143, 118, 0.12);

  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1;
  min-width: 0;
  min-height: 0;
  color: var(--drawer-ink);
}
:global(html[data-theme='dark']) .homework-board {
  --drawer-soft: rgba(255, 255, 255, 0.07);
  --drawer-accent: #3aa287;
  --drawer-accent-ink: #7ac9b3;
  --drawer-accent-soft: rgba(58, 162, 135, 0.18);
}
.board-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
  min-height: 22px;
}
.board-page {
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.board-badge {
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--drawer-accent-soft);
  color: var(--drawer-accent-ink);
  font-size: 11px;
  white-space: nowrap;
}
.ocr-toggle {
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--drawer-line);
  border-radius: 6px;
  background: transparent;
  color: var(--drawer-ink);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.ocr-toggle:hover {
  background: var(--drawer-hover);
}
.ocr-toggle.active {
  border-color: var(--drawer-accent);
  background: var(--drawer-accent-soft);
  color: var(--drawer-accent-ink);
}
.save-state {
  margin-left: auto;
  font-size: 11px;
  color: var(--drawer-muted);
  white-space: nowrap;
}
.save-error {
  font-size: 11px;
  color: #e5484d;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.board-body {
  display: flex;
  gap: 10px;
  flex: 1;
  min-height: 0;
}
@media (max-width: 900px) {
  .board-page {
    display: none;
  }
}
</style>
