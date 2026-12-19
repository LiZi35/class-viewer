<script setup lang="ts">
/**
 * 极简深灰白板：大面积画布 + 顶部少量信息 + 底部三组浅灰控件。
 * 默认只显示画布与工具条；科目页面、菜单、OCR 面板均按需弹出，保持参考图的干净界面。
 * 管理窗口与右半屏桌面白板共用这一套界面。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowLeft, ArrowRight, MagicStick, Plus } from '@element-plus/icons-vue'
import type { WhiteboardBoard } from '@shared/types'
import type { HomeworkPage } from '@renderer/composables/useHomeworkBoards'
import { useCurrentLesson } from '@renderer/composables/useCurrentLesson'
import { dayjs } from '@renderer/utils/date'
import { useWhiteboardStore } from '@renderer/stores/whiteboard'
import HomeworkCanvas from './HomeworkCanvas.vue'
import HomeworkPageRail from './HomeworkPageRail.vue'
import OcrPanel from './OcrPanel.vue'

const props = defineProps<{
  board: WhiteboardBoard | null
  ensureBoard: () => WhiteboardBoard | null
  pageKey?: string
  pageName: string
  /** 当前科目颜色（保留用于调用方兼容） */
  pageColor?: string | null
  /** 初始是否展开 OCR 面板 */
  defaultOcrOpen?: boolean
  /** 可选：用于底部页码与科目选择；不传时不渲染页码控件 */
  pages?: HomeworkPage[]
  activeKey?: string
  activeIndex?: number
  /** 是否提供“收起白板”菜单项（桌面独立窗口为 true，管理窗口内为 false） */
  closable?: boolean
  /** 是否由课程自动展示 */
  auto?: boolean
}>()

const emit = defineEmits<{
  'select-page': [key: string]
  'step-page': [delta: number]
  'manage-courses': []
  close: []
}>()

const whiteboard = useWhiteboardStore()
const { now } = useCurrentLesson()
const canvasRef = ref<InstanceType<typeof HomeworkCanvas>>()
const ocrOpen = ref(props.defaultOcrOpen ?? false)
const menuOpen = ref(false)
const pagesOpen = ref(false)
const saveError = ref('')
let saveTimer: ReturnType<typeof setTimeout> | null = null

const clockText = computed(() => dayjs(now.value).format('HH:mm'))
const savedLabel = computed(() => {
  if (whiteboard.saving) return '保存中…'
  if (!whiteboard.savedAt) return '尚未保存'
  return '已保存'
})
const hasOcrText = computed(() => Boolean(props.board?.ocrText))

const pageList = computed(() => props.pages ?? [])
const pageTotal = computed(() => pageList.value.length)
const pageNumber = computed(() =>
  Math.min(Math.max(pageTotal.value || 1, 1), (props.activeIndex ?? 0) + 1)
)
const canPrev = computed(() => (props.activeIndex ?? 0) > 0)
const canNext = computed(() => (props.activeIndex ?? 0) < pageTotal.value - 1)

/** 覆盖开启时汇总所有科目页的 OCR 文字，按页面名分区显示在同一块画布上 */
const overlaySections = computed(() => {
  const overlayOn = whiteboard.data.boards.some((item) => item.ocrOverlay && item.ocrText.trim())
  if (!overlayOn) return []
  const sections = pageList.value.length
    ? pageList.value.map((page) => ({ name: page.name, text: page.board?.ocrText ?? '' }))
    : whiteboard.data.boards.map((item) => ({ name: item.courseName, text: item.ocrText }))
  return sections
    .map((section) => ({ name: section.name, text: section.text.trim() }))
    .filter((section) => section.text.length > 0)
})
const hasOcrOverlay = computed(() => overlaySections.value.length > 0)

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

function closePanels(): void {
  menuOpen.value = false
  pagesOpen.value = false
  ocrOpen.value = false
}

function toggleMenu(): void {
  const willOpen = !menuOpen.value
  closePanels()
  menuOpen.value = willOpen
}

function togglePages(): void {
  const willOpen = !pagesOpen.value
  closePanels()
  pagesOpen.value = willOpen
}

function toggleOcr(): void {
  const willOpen = !ocrOpen.value
  closePanels()
  ocrOpen.value = willOpen
}

function selectPage(key: string): void {
  pagesOpen.value = false
  emit('select-page', key)
}

function stepPage(delta: number): void {
  pagesOpen.value = false
  emit('step-page', delta)
}

function manageFromMenu(): void {
  menuOpen.value = false
  emit('manage-courses')
}

function manageFromRail(): void {
  pagesOpen.value = false
  emit('manage-courses')
}

function closeBoard(): void {
  closePanels()
  emit('close')
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!menuOpen.value && !pagesOpen.value) return
  const target = event.target
  if (
    target instanceof Element &&
    target.closest('.wb-menu-pop, .wb-pages-pop, .wb-menu-dock, .wb-page-dock')
  ) {
    return
  }
  menuOpen.value = false
  pagesOpen.value = false
}

/** 第一下 Esc 只关闭当前弹出层，不收起整块白板 */
function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  if (!menuOpen.value && !pagesOpen.value && !ocrOpen.value) return
  event.preventDefault()
  event.stopImmediatePropagation()
  closePanels()
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  window.addEventListener('keydown', onWindowKeydown, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  window.removeEventListener('keydown', onWindowKeydown, true)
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
    <div class="board-body">
      <HomeworkCanvas
        ref="canvasRef"
        :board="board"
        :ensure-board="ensureBoard"
        :page-key="pageKey"
        :page-name="pageName"
        :overlay-sections="overlaySections"
        @draw-start="onDrawStart"
        @draw-end="onDrawEnd"
        @change="onChange"
      />

      <header class="wb-topline">
        <div class="wb-brandline">
          <span class="wb-brand">作业白板</span>
          <span class="wb-sep" aria-hidden="true">/</span>
          <span class="board-page">{{ pageName || '通用白板' }}</span>
          <span
            v-if="hasOcrText || hasOcrOverlay"
            class="wb-ocr-tag"
            :class="{ 'is-overlay': hasOcrOverlay }"
          >
            {{ hasOcrOverlay ? '覆盖中 · 全部科目' : '已识别' }}
          </span>
          <span v-if="auto" class="wb-auto">自动展示</span>
        </div>
        <div class="wb-statusline">
          <span v-if="saveError" class="save-error" role="alert">{{ saveError }}</span>
          <span v-else class="wb-save" :class="{ 'is-saving': whiteboard.saving }">
            <i aria-hidden="true" />
            {{ savedLabel }}
          </span>
          <time class="wb-clock digits">{{ clockText }}</time>
        </div>
      </header>

      <div class="wb-corner-left">
        <button
          type="button"
          class="wb-dock-tile wb-menu-dock"
          :class="{ active: menuOpen }"
          :aria-expanded="menuOpen"
          aria-label="打开菜单"
          title="菜单"
          @click="toggleMenu"
        >
          <svg
            class="dock-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
          <span>菜单</span>
        </button>
        <button
          type="button"
          class="wb-dock-tile ocr-toggle"
          :class="{ active: ocrOpen }"
          :aria-pressed="ocrOpen"
          :title="ocrOpen ? '收起文字识别面板' : '打开文字识别面板'"
          aria-label="识别"
          @click="toggleOcr"
        >
          <MagicStick />
          <span>识别</span>
        </button>
      </div>

      <div v-if="pageTotal" class="wb-corner-right wb-page-dock" role="group" aria-label="页面">
        <button
          type="button"
          class="wb-dock-cell wb-dock-add"
          title="选择科目页面"
          aria-label="选择科目页面"
          @click="togglePages"
        >
          <Plus />
          <span>科目</span>
        </button>
        <button
          type="button"
          class="wb-dock-cell wb-nav-part"
          :disabled="!canPrev"
          title="上一页（PageUp）"
          aria-label="上一页"
          @click="stepPage(-1)"
        >
          <ArrowLeft />
          <span>上一页</span>
        </button>
        <button
          type="button"
          class="wb-dock-cell wb-page-count"
          title="选择科目页面"
          :aria-label="`页码 ${pageNumber}/${pageTotal}，点击选择科目`"
          @click="togglePages"
        >
          <strong class="digits wb-page-indicator">{{ pageNumber }}/{{ pageTotal }}</strong>
          <span>页码</span>
        </button>
        <button
          type="button"
          class="wb-dock-cell wb-nav-part"
          :disabled="!canNext"
          title="下一页（PageDown）"
          aria-label="下一页"
          @click="stepPage(1)"
        >
          <ArrowRight />
          <span>下一页</span>
        </button>
      </div>

      <Transition name="wb-pop">
        <div v-if="menuOpen" class="wb-menu-pop" role="menu" aria-label="白板菜单">
          <button type="button" class="wb-menu-item" role="menuitem" @click="manageFromMenu">
            管理科目
          </button>
          <button
            v-if="closable"
            type="button"
            class="wb-menu-item is-close"
            role="menuitem"
            @click="closeBoard"
          >
            <span>收起白板</span>
            <kbd>Esc</kbd>
          </button>
          <p class="wb-menu-hint">{{ pageName }} · 书写内容自动保存</p>
        </div>
      </Transition>

      <Transition name="wb-pop">
        <div v-if="pagesOpen && pageTotal" class="wb-pages-pop">
          <HomeworkPageRail
            :pages="pageList"
            :active-key="activeKey ?? ''"
            @select="selectPage"
            @manage="manageFromRail"
          />
        </div>
      </Transition>

      <Transition name="wb-sheet">
        <aside v-if="ocrOpen" class="ocr-sheet" aria-label="文字识别面板">
          <OcrPanel
            :board="board"
            :all-boards="whiteboard.data.boards"
            :page-key="pageKey"
            :snapshot="snapshot"
            :ensure-board="ensureBoard"
            @change="onChange"
          />
        </aside>
      </Transition>
    </div>
  </section>
</template>

<style scoped>
.homework-board {
  --board-bg: #343434;
  --toolbar-bg: #e5e5e5;
  --toolbar-hover: #d8d8d8;
  --toolbar-ink: #464646;
  --panel-bg: #eaeaea;
  --board-green: #0b7658;

  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--board-bg);
  color: #f2f2f2;
  container-type: inline-size;
}
.board-body {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
}
.wb-topline {
  position: absolute;
  z-index: 5;
  top: 0;
  right: 0;
  left: 0;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 24px;
  pointer-events: none;
  user-select: none;
}
.wb-brandline {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 7px;
  min-width: 0;
}
.wb-brand {
  color: #f2f2f2;
  font-size: 19px;
  font-weight: 650;
  letter-spacing: 0.04em;
  white-space: nowrap;
}
.wb-sep {
  color: #6e6e6e;
  font-size: 13px;
}
.board-page {
  max-width: 190px;
  overflow: hidden;
  color: #cfcfcf;
  font-size: 13px;
  font-weight: 400;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wb-auto {
  align-self: center;
  padding: 2px 5px;
  border: 1px solid rgba(111, 197, 168, 0.5);
  color: #79c3a9;
  font-size: 9.5px;
  line-height: 1;
  white-space: nowrap;
}
.wb-ocr-tag {
  align-self: center;
  color: #959595;
  font-size: 10px;
  white-space: nowrap;
}
.wb-ocr-tag.is-overlay {
  color: #79c3a9;
}
.wb-statusline {
  display: flex;
  align-items: center;
  flex: none;
  gap: 14px;
}
.wb-save {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: #9b9b9b;
  font-size: 10.5px;
  white-space: nowrap;
}
.wb-save i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #5caf93;
}
.wb-save.is-saving i {
  animation: wb-save-pulse 0.9s ease-in-out infinite alternate;
}
.save-error {
  max-width: 210px;
  overflow: hidden;
  color: #f39b9b;
  font-size: 10.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wb-clock {
  color: #f2f2f2;
  font-size: 22px;
  font-weight: 400;
  line-height: 1;
  letter-spacing: 0.02em;
  white-space: nowrap;
}
.wb-corner-left {
  position: absolute;
  z-index: 6;
  bottom: 20px;
  left: 20px;
  display: flex;
  gap: 4px;
}
.wb-dock-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 58px;
  height: 54px;
  padding: 0;
  border: none;
  border-radius: 1px;
  background: var(--toolbar-bg);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
  color: var(--toolbar-ink);
  font: inherit;
  font-size: 10.5px;
  line-height: 1;
  cursor: pointer;
  transition:
    background 0.12s ease,
    color 0.12s ease;
}
.wb-dock-tile svg {
  width: 19px;
  height: 19px;
}
.wb-dock-tile:hover {
  background: #f1f1f1;
}
.wb-dock-tile.active {
  background: var(--board-green);
  color: #ffffff;
}
.wb-corner-right {
  position: absolute;
  z-index: 6;
  right: 20px;
  bottom: 20px;
  display: flex;
  align-items: stretch;
  height: 54px;
  border-radius: 1px;
  background: var(--toolbar-bg);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
  color: var(--toolbar-ink);
}
.wb-dock-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  height: 100%;
  padding: 0 6px;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 10.5px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.12s ease;
}
.wb-dock-cell + .wb-dock-cell {
  border-left: 1px solid rgba(0, 0, 0, 0.09);
}
.wb-dock-cell:hover:not(:disabled) {
  background: var(--toolbar-hover);
}
.wb-dock-cell:disabled {
  opacity: 0.35;
  cursor: default;
}
.wb-dock-cell svg {
  width: 18px;
  height: 18px;
}
.wb-dock-add {
  width: 56px;
}
.wb-nav-part {
  width: 52px;
}
.wb-page-count {
  width: 58px;
}
.wb-page-count strong {
  font-size: 15px;
  font-weight: 500;
  line-height: 1.05;
}
.wb-page-count span {
  color: #6d6d6d;
}
.wb-dock-tile:focus-visible,
.wb-dock-cell:focus-visible,
.wb-menu-item:focus-visible {
  outline: 2px solid #6fc5a8;
  outline-offset: 2px;
}
.wb-menu-pop {
  position: absolute;
  z-index: 12;
  bottom: 84px;
  left: 20px;
  width: 192px;
  padding: 5px;
  border: 1px solid rgba(0, 0, 0, 0.11);
  border-radius: 2px;
  background: var(--panel-bg);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.32);
  color: #333333;
}
.wb-menu-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  height: 35px;
  padding: 0 10px;
  border: none;
  background: transparent;
  color: #333333;
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}
.wb-menu-item:hover {
  background: #d7d7d7;
}
.wb-menu-item.is-close:hover {
  background: #e2c8c8;
  color: #8f2020;
}
.wb-menu-item kbd {
  color: #777777;
  font: inherit;
  font-size: 10px;
}
.wb-menu-hint {
  margin: 4px 10px 5px;
  color: #777777;
  font-size: 10px;
  line-height: 1.45;
}
.wb-pages-pop {
  position: absolute;
  z-index: 12;
  right: 20px;
  bottom: 84px;
  display: flex;
  width: 254px;
  max-height: min(440px, calc(100% - 150px));
  padding: 8px;
  overflow: hidden;
  border: 1px solid rgba(0, 0, 0, 0.11);
  border-radius: 2px;
  background: var(--panel-bg);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.32);
  color: #333333;
}
.wb-pages-pop :deep(.homework-page-rail) {
  flex: 1;
  width: 100%;
  min-height: 0;
}
.ocr-sheet {
  --drawer-ink: #2c2c2c;
  --drawer-muted: #6b6b6b;
  --drawer-line: #c9c9c9;
  --drawer-hover: rgba(0, 0, 0, 0.06);
  --drawer-soft: #f1f1f1;
  --drawer-accent: #0b7658;
  --drawer-accent-ink: #075c45;
  --drawer-accent-soft: rgba(11, 118, 88, 0.12);

  position: absolute;
  z-index: 11;
  top: 62px;
  right: 20px;
  bottom: 88px;
  width: min(300px, calc(100% - 40px));
  overflow: hidden;
  border: 1px solid rgba(0, 0, 0, 0.16);
  border-radius: 2px;
  background: #eeeeee;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.36);
  color: #2c2c2c;
}
.ocr-sheet :deep(.ocr-panel) {
  width: 100%;
  height: 100%;
  border: none;
  border-radius: 0;
  background: transparent;
}
.wb-pop-enter-active,
.wb-pop-leave-active {
  transition:
    opacity 0.14s ease,
    transform 0.14s ease;
}
.wb-pop-enter-from,
.wb-pop-leave-to {
  opacity: 0;
  transform: translateY(6px);
}
.wb-sheet-enter-active,
.wb-sheet-leave-active {
  transition:
    opacity 0.16s ease,
    transform 0.16s ease;
}
.wb-sheet-enter-from,
.wb-sheet-leave-to {
  opacity: 0;
  transform: translateX(10px);
}
@keyframes wb-save-pulse {
  from {
    opacity: 0.35;
  }
  to {
    opacity: 1;
  }
}
@container (max-width: 720px) {
  .wb-topline {
    padding: 14px 16px;
  }
  .wb-clock {
    font-size: 20px;
  }
  .wb-corner-left {
    bottom: 14px;
    left: 14px;
  }
  .wb-corner-right {
    right: 14px;
    bottom: 14px;
    height: 48px;
  }
  .wb-dock-tile {
    width: 52px;
    height: 48px;
    font-size: 10px;
  }
  .wb-dock-tile svg {
    width: 18px;
    height: 18px;
  }
  .wb-dock-cell {
    padding: 0 4px;
    font-size: 10px;
  }
  .wb-dock-add {
    width: 48px;
  }
  .wb-nav-part {
    width: 46px;
  }
  .wb-page-count {
    width: 50px;
  }
  .wb-menu-pop {
    bottom: 70px;
    left: 14px;
  }
  .wb-pages-pop {
    right: 14px;
    bottom: 70px;
    max-height: min(410px, calc(100% - 132px));
  }
  .ocr-sheet {
    top: 54px;
    right: 14px;
    bottom: 74px;
    width: min(290px, calc(100% - 28px));
  }
}
@container (max-width: 580px) {
  .wb-topline {
    padding: 12px 14px;
  }
  .wb-brand {
    font-size: 17px;
  }
  .board-page {
    max-width: 130px;
    font-size: 12px;
  }
  .wb-clock {
    font-size: 18px;
  }
  .wb-save {
    display: none;
  }
  .wb-dock-tile {
    width: 42px;
    height: 42px;
  }
  .wb-dock-tile span,
  .wb-dock-cell span {
    display: none;
  }
  .wb-corner-right {
    height: 42px;
  }
  .wb-dock-add {
    width: 40px;
  }
  .wb-nav-part {
    width: 38px;
  }
  .wb-page-count {
    width: 44px;
  }
  .wb-menu-pop {
    bottom: 64px;
  }
  .wb-pages-pop {
    bottom: 64px;
    max-height: calc(100% - 118px);
  }
  .ocr-sheet {
    top: 48px;
    bottom: 66px;
    width: min(278px, calc(100% - 28px));
  }
}
@media (max-height: 520px) {
  .wb-topline {
    padding-top: 10px;
    padding-bottom: 10px;
  }
  .wb-corner-left,
  .wb-corner-right {
    bottom: 10px;
  }
  .wb-menu-pop,
  .wb-pages-pop {
    bottom: 74px;
  }
  .ocr-sheet {
    top: 44px;
    bottom: 62px;
  }
}
</style>
