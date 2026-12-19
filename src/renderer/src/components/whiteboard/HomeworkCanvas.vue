<script setup lang="ts">
/**
 * 单页手写画布（极简深灰白板）：
 * 深灰画布 + 底部浅灰五格工具条（选择 / 笔 / 橡皮 / 清空 / 撤消）。
 * 点击“笔”展开一个按需显示的颜色与粗细面板，默认不占用画布空间。
 * 笔画以 0~1 的相对坐标保存，窗口缩放、右半屏尺寸变化后都能还原。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Brush, Delete, RefreshLeft } from '@element-plus/icons-vue'
import type { WhiteboardBoard, WhiteboardPoint, WhiteboardStroke } from '@shared/types'
import { WHITEBOARD_LIMITS } from '@shared/whiteboard'

type Tool = 'pen' | 'eraser'

const props = defineProps<{
  board: WhiteboardBoard | null
  /** 首次书写时创建本页白板对象（由 useHomeworkBoards 提供） */
  ensureBoard: () => WhiteboardBoard | null
  /** 当前页面标识；切换页面后清掉上一页的本地临时引用 */
  pageKey?: string
  pageName: string
  /** 当前覆盖在白板上的 OCR 文字分组（为空表示未启用覆盖） */
  overlaySections?: Array<{ name: string; text: string }>
}>()

const emit = defineEmits<{
  /** 开始书写 / 擦除：期间父组件暂停保存，避免广播回来的副本截断这一笔 */
  'draw-start': []
  'draw-end': [changed: boolean]
  /** 撤销、清空等立即完成的数据变化 */
  change: []
}>()

const canvasRef = ref<HTMLCanvasElement>()
const canvasWrap = ref<HTMLDivElement>()
const toolsRoot = ref<HTMLDivElement>()
/** 本页刚刚创建（父组件尚未拿到新 prop）时先记在这里，保证第一笔就能画出来 */
const localBoard = ref<WhiteboardBoard | null>(null)
const currentBoard = computed(() => props.board ?? localBoard.value)

/** 深灰底板上使用明亮粉笔色；前四项对应常用的白 / 红 / 黄 / 绿 */
const penColors = [
  { value: '#F5F5F5', name: '粉笔白' },
  { value: '#FF8A80', name: '珊瑚红' },
  { value: '#FFD166', name: '暖黄' },
  { value: '#67D5A5', name: '薄荷绿' },
  { value: '#66BDF7', name: '天蓝' },
  { value: '#C8A2FF', name: '淡紫' }
] as const
const penWidths = [
  { value: 2, name: '细笔' },
  { value: 4, name: '中笔' },
  { value: 8, name: '粗笔' }
] as const

const penColor = ref<string>(penColors[0].value)
const penWidth = ref<number>(4)
const tool = ref<Tool>('pen')
const paletteOpen = ref(false)
const drawing = ref(false)
const clearArmed = ref(false)
const canvasWidth = ref(1)
const canvasHeight = ref(1)

const overlaySections = computed(() => props.overlaySections ?? [])
const overlayText = computed(() =>
  overlaySections.value
    .map((section) =>
      overlaySections.value.length > 1 ? `${section.name}\n${section.text}` : section.text
    )
    .join('\n\n')
)

/** 按汇总文字长度与画布尺寸估算可读字号，让整页 OCR 结果能完整落在画布内 */
const overlayFontSize = computed(() => {
  const length = Math.max(
    1,
    overlayText.value.replace(/\s/g, '').length || overlayText.value.length
  )
  const usableWidth = Math.max(200, canvasWidth.value - 96)
  const usableHeight = Math.max(140, canvasHeight.value - 192)
  const size = Math.sqrt((usableWidth * usableHeight * 0.9) / (length * 1.55))
  return Math.max(10, Math.min(30, Math.round(size)))
})
const locked = computed(() => Boolean(overlayText.value))

let activeStroke: WhiteboardStroke | null = null
let erasing = false
let erasedDuringDrag = false
let lastErasePoint: WhiteboardPoint | null = null
let viewWidth = 1
let viewHeight = 1
let clearTimer: ReturnType<typeof setTimeout> | null = null
let resizeObserver: ResizeObserver | null = null

function strokes(): WhiteboardStroke[] {
  return currentBoard.value?.strokes ?? []
}

/** 需要写入时取当前页的白板；第一次动笔时创建 */
function ensureCurrentBoard(): WhiteboardBoard | null {
  if (props.board) return props.board
  if (!localBoard.value) localBoard.value = props.ensureBoard()
  return localBoard.value
}

function setupCanvas(): void {
  const canvas = canvasRef.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  if (rect.width < 2 || rect.height < 2) return
  const dpr = window.devicePixelRatio || 1
  viewWidth = rect.width
  viewHeight = rect.height
  canvasWidth.value = rect.width
  canvasHeight.value = rect.height
  canvas.width = Math.max(1, Math.round(rect.width * dpr))
  canvas.height = Math.max(1, Math.round(rect.height * dpr))
  redraw()
}

/** 旧版白底上的墨黑笔画在深灰底板上改为粉笔白显示，原笔画数据不变 */
function inkColor(color: string): string {
  const lower = color.toLowerCase()
  return lower === '#000000' || lower === '#111111' ? '#F5F5F5' : color
}

/** 用中点二次曲线把采样点连成顺滑的板书笔迹 */
function traceStroke(
  context: CanvasRenderingContext2D,
  stroke: WhiteboardStroke,
  width: number,
  height: number
): void {
  const points = stroke.points
  if (!points.length) return
  context.beginPath()
  context.moveTo(points[0].x * width, points[0].y * height)
  if (points.length === 2) {
    context.lineTo(points[1].x * width, points[1].y * height)
  } else {
    for (let index = 1; index < points.length - 1; index++) {
      const point = points[index]
      const next = points[index + 1]
      const midX = ((point.x + next.x) / 2) * width
      const midY = ((point.y + next.y) / 2) * height
      context.quadraticCurveTo(point.x * width, point.y * height, midX, midY)
    }
    const last = points[points.length - 1]
    context.lineTo(last.x * width, last.y * height)
  }
  context.stroke()
}

function drawStroke(context: CanvasRenderingContext2D, stroke: WhiteboardStroke): void {
  if (!stroke.points.length) return
  const color = inkColor(stroke.color)
  context.strokeStyle = color
  context.fillStyle = color
  context.lineWidth = stroke.width
  context.lineCap = 'round'
  context.lineJoin = 'round'
  if (stroke.points.length === 1) {
    const point = stroke.points[0]
    context.beginPath()
    context.arc(point.x * viewWidth, point.y * viewHeight, stroke.width / 2, 0, Math.PI * 2)
    context.fill()
    return
  }
  traceStroke(context, stroke, viewWidth, viewHeight)
}

function redraw(): void {
  const canvas = canvasRef.value
  const context = canvas?.getContext('2d')
  if (!context || !canvas) return
  const dpr = window.devicePixelRatio || 1
  context.setTransform(1, 0, 0, 1, 0, 0)
  // 画布保持透明，让深灰底色从下方透出来；OCR 截图时再单独铺白底
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.setTransform(dpr, 0, 0, dpr, 0, 0)
  // OCR 覆盖层显示时自动隐藏本页笔迹；取消覆盖后这里会重新绘出原笔画
  if (locked.value) return
  for (const stroke of strokes()) {
    context.save()
    drawStroke(context, stroke)
    context.restore()
  }
}

/** 供 OCR 使用的图片：按当前页面比例重绘为白底黑字的清晰大图 */
function snapshot(): string | null {
  if (!strokes().length) return null
  const width = 1800
  const ratio = viewWidth > 1 && viewHeight > 1 ? viewHeight / viewWidth : 0.42
  const height = Math.max(240, Math.round(width * ratio))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return null
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.strokeStyle = '#111111'
  context.fillStyle = '#111111'
  context.lineCap = 'round'
  context.lineJoin = 'round'
  const lineScale = viewWidth > 1 ? width / viewWidth : 2
  for (const stroke of strokes()) {
    const lineWidth = Math.max(2, stroke.width * lineScale)
    context.lineWidth = lineWidth
    if (stroke.points.length === 1) {
      const point = stroke.points[0]
      context.beginPath()
      context.arc(point.x * width, point.y * height, lineWidth / 2, 0, Math.PI * 2)
      context.fill()
      continue
    }
    traceStroke(context, stroke, width, height)
  }
  return canvas.toDataURL('image/png')
}

function pointFromEvent(event: PointerEvent): WhiteboardPoint {
  const canvas = canvasRef.value
  if (!canvas) return { x: 0, y: 0 }
  const rect = canvas.getBoundingClientRect()
  return {
    x: Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width))),
    y: Math.min(1, Math.max(0, (event.clientY - rect.top) / Math.max(1, rect.height)))
  }
}

function touchBoard(board: WhiteboardBoard): void {
  board.updatedAt = new Date().toISOString()
}

function cancelClearConfirm(): void {
  if (clearTimer) clearTimeout(clearTimer)
  clearTimer = null
  clearArmed.value = false
}

function eraseAt(point: WhiteboardPoint): boolean {
  const board = currentBoard.value
  if (!board) return false
  let changed = false
  const threshold = 12
  for (let i = board.strokes.length - 1; i >= 0; i--) {
    const stroke = board.strokes[i]
    const hit = stroke.points.some(
      (item) =>
        Math.hypot((item.x - point.x) * viewWidth, (item.y - point.y) * viewHeight) <=
        stroke.width / 2 + threshold
    )
    if (hit) {
      board.strokes.splice(i, 1)
      changed = true
    }
  }
  if (changed) {
    touchBoard(board)
    redraw()
  }
  return changed
}

function maxSampleJump(): number {
  return Math.max(60, Math.min(220, Math.hypot(viewWidth, viewHeight) * 0.2))
}

function appendPoint(point: WhiteboardPoint, force = false): void {
  if (!activeStroke) return
  const last = activeStroke.points[activeStroke.points.length - 1]
  const distance = Math.hypot((point.x - last.x) * viewWidth, (point.y - last.y) * viewHeight)
  if (distance < 1.2 || (!force && distance > maxSampleJump())) return
  if (activeStroke.points.length < WHITEBOARD_LIMITS.pointsPerStrokeMax)
    activeStroke.points.push(point)
}

/**
 * 一次 pointermove 可能合并多个高频采样点（Windows 触控笔 / 快速拖动尤其常见）。
 * 连续读取合并点以保留完整笔迹，同时过滤异常跳点，避免偶发的远距离坐标把笔画拉成折线。
 */
function pointerSamples(event: PointerEvent): PointerEvent[] {
  const coalesced = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : []
  const samples = coalesced.length ? [...coalesced] : [event]
  const last = samples[samples.length - 1]
  if (last.clientX !== event.clientX || last.clientY !== event.clientY) samples.push(event)
  return samples
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0 || locked.value) return
  const canvas = canvasRef.value
  if (!canvas) return
  canvas.setPointerCapture(event.pointerId)
  cancelClearConfirm()
  emit('draw-start')
  const point = pointFromEvent(event)
  drawing.value = true
  if (tool.value === 'eraser') {
    erasing = true
    lastErasePoint = point
    erasedDuringDrag = eraseAt(point)
    return
  }
  const board = ensureCurrentBoard()
  if (!board) return
  const stroke: WhiteboardStroke = {
    color: penColor.value,
    width: penWidth.value,
    points: [point]
  }
  board.strokes.push(stroke)
  touchBoard(board)
  activeStroke = stroke
  redraw()
}

function onPointerMove(event: PointerEvent): void {
  if (erasing) {
    for (const sample of pointerSamples(event)) {
      const point = pointFromEvent(sample)
      if (
        lastErasePoint &&
        Math.hypot(
          (point.x - lastErasePoint.x) * viewWidth,
          (point.y - lastErasePoint.y) * viewHeight
        ) > maxSampleJump()
      ) {
        continue
      }
      lastErasePoint = point
      if (eraseAt(point)) erasedDuringDrag = true
    }
    return
  }
  if (!activeStroke) return
  for (const sample of pointerSamples(event)) appendPoint(pointFromEvent(sample))
  redraw()
}

function finishStroke(event?: PointerEvent): void {
  const canvas = canvasRef.value
  if (canvas && event && canvas.hasPointerCapture(event.pointerId)) {
    canvas.releasePointerCapture(event.pointerId)
  }
  // pointerup 的坐标是可信的最终落点：即使系统合并 / 丢弃了部分移动事件，也把末尾补齐
  if (event?.type === 'pointerup') {
    const point = pointFromEvent(event)
    if (erasing) {
      if (eraseAt(point)) erasedDuringDrag = true
    } else if (activeStroke) {
      appendPoint(point, true)
      redraw()
    }
  }
  const changed = Boolean(activeStroke) || erasedDuringDrag
  activeStroke = null
  erasing = false
  erasedDuringDrag = false
  lastErasePoint = null
  drawing.value = false
  emit('draw-end', changed)
}

function setEraser(): void {
  cancelClearConfirm()
  paletteOpen.value = false
  if (locked.value) return
  tool.value = 'eraser'
}

function onPenClick(): void {
  if (locked.value) return
  cancelClearConfirm()
  tool.value = 'pen'
  paletteOpen.value = !paletteOpen.value
}

function setPenColor(color: string): void {
  if (locked.value) return
  penColor.value = color
  tool.value = 'pen'
}

function setPenWidth(width: number): void {
  if (locked.value) return
  penWidth.value = width
  tool.value = 'pen'
}

function undo(): void {
  const board = currentBoard.value
  if (locked.value || !board?.strokes.length) return
  board.strokes.pop()
  touchBoard(board)
  redraw()
  emit('change')
}

/** 清空需要点两下确认：右半屏白板不弹系统对话框打断课堂 */
function clearStrokes(): void {
  const board = currentBoard.value
  if (locked.value || !board?.strokes.length) return
  if (!clearArmed.value) {
    clearArmed.value = true
    if (clearTimer) clearTimeout(clearTimer)
    clearTimer = setTimeout(() => {
      clearArmed.value = false
      clearTimer = null
    }, 4000)
    return
  }
  cancelClearConfirm()
  board.strokes = []
  touchBoard(board)
  redraw()
  emit('change')
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!paletteOpen.value) return
  const target = event.target
  if (target instanceof Node && toolsRoot.value?.contains(target)) return
  paletteOpen.value = false
}

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !paletteOpen.value) return
  event.preventDefault()
  event.stopPropagation()
  paletteOpen.value = false
}

/** 尺寸变化（窗口缩放、科目页栏收起/展开）后重新设置画布并重绘 */
watch([() => props.pageKey, () => props.board], ([pageKey, board], [oldPageKey]) => {
  if (pageKey !== oldPageKey || board) localBoard.value = null
  cancelClearConfirm()
  paletteOpen.value = false
  if (board || pageKey !== oldPageKey) void nextTick(() => setupCanvas())
  else redraw()
})

watch(overlayText, (active) => {
  if (active) {
    paletteOpen.value = false
    cancelClearConfirm()
  }
  redraw()
})

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  window.addEventListener('keydown', onWindowKeydown, true)
  void nextTick(() => {
    setupCanvas()
    if (canvasWrap.value && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => setupCanvas())
      resizeObserver.observe(canvasWrap.value)
    }
  })
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  window.removeEventListener('keydown', onWindowKeydown, true)
  resizeObserver?.disconnect()
  if (clearTimer) clearTimeout(clearTimer)
})

defineExpose({ snapshot, redraw })
</script>

<template>
  <div class="canvas-area">
    <div ref="canvasWrap" class="canvas-wrap">
      <div v-if="locked" class="ocr-overlay" role="note" aria-label="OCR 文字覆盖层">
        <div class="ocr-overlay-text" :style="{ fontSize: `${overlayFontSize}px` }">
          <section
            v-for="(section, index) in overlaySections"
            :key="`${section.name}-${index}`"
            class="ocr-overlay-section"
          >
            <h3 v-if="overlaySections.length > 1" class="ocr-overlay-title">{{ section.name }}</h3>
            <p class="ocr-overlay-body">{{ section.text }}</p>
          </section>
        </div>
      </div>
      <canvas
        ref="canvasRef"
        class="canvas"
        :class="{
          'is-drawing': drawing,
          'is-eraser': tool === 'eraser',
          'is-ocr-overlay': locked
        }"
        @pointerdown.prevent="onPointerDown"
        @pointermove.prevent="onPointerMove"
        @pointerup="finishStroke"
        @pointercancel="finishStroke"
      />
      <div v-if="!strokes().length && !locked" class="canvas-empty">
        <span class="empty-title">
          {{ pageName ? `在「${pageName}」上开始书写` : '开始书写' }}
        </span>
        <small>点击下方画笔，在画布上直接书写</small>
      </div>
    </div>

    <div ref="toolsRoot" class="canvas-tools">
      <Transition name="pen-palette">
        <div v-if="paletteOpen && !locked" class="pen-palette" role="dialog" aria-label="画笔设置">
          <div class="palette-row">
            <span class="palette-label">颜色</span>
            <div class="palette-colors" role="group" aria-label="画笔颜色">
              <button
                v-for="item in penColors"
                :key="item.value"
                type="button"
                class="color-btn"
                :class="{ active: penColor === item.value }"
                :style="{ '--pen': item.value }"
                :title="item.name"
                :aria-label="`画笔颜色：${item.name}`"
                :aria-pressed="penColor === item.value"
                @click="setPenColor(item.value)"
              />
            </div>
          </div>
          <div class="palette-row">
            <span class="palette-label">粗细</span>
            <div class="palette-widths" role="group" aria-label="画笔粗细">
              <button
                v-for="item in penWidths"
                :key="item.value"
                type="button"
                class="width-btn"
                :class="{ active: penWidth === item.value }"
                :title="item.name"
                :aria-label="`画笔粗细：${item.name}`"
                :aria-pressed="penWidth === item.value"
                @click="setPenWidth(item.value)"
              >
                <i :style="{ width: `${item.value + 5}px`, height: `${item.value + 5}px` }" />
              </button>
            </div>
          </div>
        </div>
      </Transition>

      <div class="canvas-toolbar" role="toolbar" aria-label="白板工具">
        <button
          type="button"
          class="canvas-tool"
          data-tool="pen"
          :class="{ active: tool === 'pen' }"
          :aria-pressed="tool === 'pen'"
          :disabled="locked"
          :title="
            locked
              ? 'OCR 覆盖中，取消覆盖后可继续书写'
              : paletteOpen
                ? '收起画笔设置'
                : '画笔（点击可选择颜色和粗细）'
          "
          @click="onPenClick"
        >
          <Brush />
          <span>笔</span>
        </button>
        <button
          type="button"
          class="canvas-tool"
          data-tool="eraser"
          :class="{ active: tool === 'eraser' }"
          :aria-pressed="tool === 'eraser'"
          :disabled="locked"
          :title="locked ? 'OCR 覆盖中，取消覆盖后可使用橡皮' : '橡皮擦（划过可整笔擦除）'"
          @click="setEraser"
        >
          <svg
            class="tool-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="m7 17-3-3 8-8a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L11 19H8z" />
            <path d="m11 10 5 5" />
            <path d="M11 19h8" />
          </svg>
          <span>橡皮</span>
        </button>
        <button
          type="button"
          class="canvas-tool"
          data-tool="clear"
          :class="{ 'is-armed': clearArmed }"
          :disabled="locked || !strokes().length"
          :title="clearArmed ? '再次点击确认清空本页' : '清空本页（需二次确认）'"
          @click="clearStrokes"
        >
          <Delete />
          <span>{{ clearArmed ? '确认清空' : '清空' }}</span>
        </button>
        <button
          type="button"
          class="canvas-tool"
          data-tool="undo"
          :disabled="locked || !strokes().length"
          title="撤消上一笔"
          @click="undo"
        >
          <RefreshLeft />
          <span>撤消</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.canvas-area {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  background: #343434;
  font-family: var(--font-ui);
  container-name: canvas-area;
  container-type: inline-size;
}
.canvas-wrap {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: #343434;
  isolation: isolate;
}
.ocr-overlay {
  position: absolute;
  z-index: 0;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 86px 48px 108px;
  overflow: hidden;
  pointer-events: none;
}
.ocr-overlay-text {
  width: 100%;
  max-height: 100%;
  overflow: hidden;
  color: rgba(242, 242, 242, 0.86);
  font-family: var(--font-ui);
  font-weight: 400;
  line-height: 1.55;
  letter-spacing: 0.01em;
  text-align: center;
}
.ocr-overlay-section + .ocr-overlay-section {
  margin-top: 0.6em;
  padding-top: 0.55em;
  border-top: 1px solid rgba(255, 255, 255, 0.18);
}
.ocr-overlay-title {
  margin: 0 0 0.25em;
  color: #79c3a9;
  font-size: 0.66em;
  font-weight: 600;
  line-height: 1.4;
  letter-spacing: 0.1em;
}
.ocr-overlay-body {
  margin: 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.canvas {
  position: relative;
  z-index: 1;
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
  cursor: crosshair;
}
.canvas.is-eraser {
  cursor: cell;
}
.canvas.is-ocr-overlay {
  cursor: default;
}
.canvas.is-drawing {
  cursor: default;
}
.canvas-empty {
  position: absolute;
  z-index: 2;
  inset: 72px 24px 108px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 20px;
  color: #8c8c8c;
  text-align: center;
  pointer-events: none;
}
.empty-title {
  max-width: 100%;
  overflow: hidden;
  color: #909090;
  font-size: 18px;
  font-weight: 500;
  letter-spacing: 0.02em;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.canvas-empty small {
  color: #6e6e6e;
  font-size: 11px;
}
.canvas-tools {
  position: absolute;
  z-index: 8;
  bottom: 20px;
  left: 50%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  transform: translateX(-50%);
}
.canvas-toolbar {
  display: flex;
  align-items: stretch;
  height: 56px;
  border-radius: 1px;
  background: #e5e5e5;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.22);
  color: #464646;
}
.canvas-tool {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 62px;
  height: 56px;
  padding: 0;
  border: none;
  border-right: 1px solid rgba(0, 0, 0, 0.09);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
  transition:
    background 0.12s ease,
    color 0.12s ease;
}
.canvas-tool:last-child {
  border-right: none;
}
.canvas-tool svg,
.canvas-tool .tool-icon {
  flex: none;
  width: 19px;
  height: 19px;
}
.canvas-tool:hover:not(:disabled) {
  background: #d7d7d7;
}
.canvas-tool.active {
  background: #0b7658;
  color: #ffffff;
}
.canvas-tool:hover.active {
  background: #0c8161;
}
.canvas-tool:disabled {
  opacity: 0.35;
  cursor: default;
}
.canvas-tool.is-armed {
  background: #b94a48;
  color: #ffffff;
}
.canvas-tool:focus-visible,
.color-btn:focus-visible,
.width-btn:focus-visible {
  outline: 2px solid #6fc5a8;
  outline-offset: -2px;
}
.pen-palette {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 12px 14px;
  border: 1px solid rgba(0, 0, 0, 0.14);
  border-radius: 2px;
  background: #e9e9e9;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
  color: #333333;
}
.palette-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.palette-label {
  flex: none;
  width: 28px;
  color: #666666;
  font-size: 11px;
}
.palette-colors {
  display: flex;
  align-items: center;
  gap: 8px;
}
.color-btn {
  position: relative;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 2px solid #e9e9e9;
  border-radius: 50%;
  background: var(--pen);
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.25);
  cursor: pointer;
  transition: transform 0.12s ease;
}
.color-btn:hover {
  transform: scale(1.12);
}
.color-btn.active {
  box-shadow: 0 0 0 2px #0b7658;
}
.palette-widths {
  display: flex;
  align-items: center;
  gap: 5px;
}
.width-btn {
  display: grid;
  place-items: center;
  width: 30px;
  height: 28px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 2px;
  background: transparent;
  cursor: pointer;
}
.width-btn i {
  display: block;
  border-radius: 50%;
  background: #333333;
}
.width-btn:hover {
  background: #d9d9d9;
}
.width-btn.active {
  border-color: #0b7658;
  background: rgba(11, 118, 88, 0.1);
}
.pen-palette-enter-active,
.pen-palette-leave-active {
  transition:
    opacity 0.14s ease,
    transform 0.14s ease;
}
.pen-palette-enter-from,
.pen-palette-leave-to {
  opacity: 0;
  transform: translateY(5px);
}
@container canvas-area (max-width: 760px) {
  .canvas-tools {
    bottom: 14px;
  }
  .canvas-toolbar {
    height: 50px;
  }
  .canvas-tool {
    width: 54px;
    height: 50px;
    font-size: 10px;
  }
  .canvas-tool svg,
  .canvas-tool .tool-icon {
    width: 18px;
    height: 18px;
  }
}
@container canvas-area (max-width: 700px) {
  /* 两侧浅灰控件宽度不对称，窄窗口里把中间工具条略向左让一点，避免和右侧页码条相碰 */
  .canvas-tools {
    left: calc(50% - 32px);
  }
}
@container canvas-area (max-width: 600px) {
  .canvas-toolbar {
    height: 44px;
  }
  .canvas-tool {
    width: 48px;
    height: 44px;
  }
  .pen-palette {
    gap: 6px;
    padding: 9px 10px;
  }
}
@container canvas-area (max-width: 520px) {
  .canvas-tool {
    width: 43px;
    font-size: 9.5px;
  }
  .canvas-tool svg,
  .canvas-tool .tool-icon {
    width: 16px;
    height: 16px;
  }
  .empty-title {
    font-size: 17px;
  }
}
@media (max-height: 520px) {
  .canvas-empty {
    gap: 4px;
    padding: 8px;
  }
  .empty-title {
    font-size: 17px;
  }
  .canvas-empty small {
    display: none;
  }
}
</style>
