<script setup lang="ts">
/**
 * 单页手写画布：笔色、粗细、橡皮擦、撤销、清空。
 * 笔画以 0~1 的相对坐标保存，窗口缩放、抽屉展开高度变化后都能还原。
 * 同时提供 snapshot()，把这一页渲染成黑底白字的图片供 OCR 识别。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Delete, RefreshLeft } from '@element-plus/icons-vue'
import type { WhiteboardBoard, WhiteboardPoint, WhiteboardStroke } from '@shared/types'
import { WHITEBOARD_LIMITS } from '@shared/whiteboard'

const props = defineProps<{
  board: WhiteboardBoard | null
  /** 首次书写时创建本页白板对象（由 useHomeworkBoards 提供） */
  ensureBoard: () => WhiteboardBoard | null
  pageName: string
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
/** 本页刚刚创建（父组件尚未拿到新 prop）时先记在这里，保证第一笔就能画出来 */
const localBoard = ref<WhiteboardBoard | null>(null)
const currentBoard = computed(() => props.board ?? localBoard.value)
const penColors = ['#111111', '#E5484D', '#4F8EF7', '#2BB673', '#F5A524', '#8E6CEF'] as const
const penWidths = [2, 4, 8] as const
const penColor = ref<string>(penColors[0])
const penWidth = ref<number>(4)
const eraser = ref(false)
const drawing = ref(false)
const clearArmed = ref(false)

let activeStroke: WhiteboardStroke | null = null
let erasing = false
let erasedDuringDrag = false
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
  canvas.width = Math.max(1, Math.round(rect.width * dpr))
  canvas.height = Math.max(1, Math.round(rect.height * dpr))
  redraw()
}

function drawStroke(context: CanvasRenderingContext2D, stroke: WhiteboardStroke): void {
  if (!stroke.points.length) return
  context.strokeStyle = stroke.color
  context.fillStyle = stroke.color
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
  context.beginPath()
  stroke.points.forEach((point, index) => {
    const x = point.x * viewWidth
    const y = point.y * viewHeight
    if (index === 0) context.moveTo(x, y)
    else context.lineTo(x, y)
  })
  context.stroke()
}

function redraw(): void {
  const canvas = canvasRef.value
  const context = canvas?.getContext('2d')
  if (!context || !canvas) return
  const dpr = window.devicePixelRatio || 1
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.setTransform(dpr, 0, 0, dpr, 0, 0)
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
    context.beginPath()
    stroke.points.forEach((point, index) => {
      const x = point.x * width
      const y = point.y * height
      if (index === 0) context.moveTo(x, y)
      else context.lineTo(x, y)
    })
    context.stroke()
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

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0) return
  const canvas = canvasRef.value
  if (!canvas) return
  canvas.setPointerCapture(event.pointerId)
  emit('draw-start')
  const point = pointFromEvent(event)
  if (eraser.value) {
    erasing = true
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
  drawing.value = true
  clearArmed.value = false
  redraw()
}

function onPointerMove(event: PointerEvent): void {
  const point = pointFromEvent(event)
  if (erasing) {
    if (eraseAt(point)) erasedDuringDrag = true
    return
  }
  if (!activeStroke) return
  const last = activeStroke.points[activeStroke.points.length - 1]
  if (Math.hypot((point.x - last.x) * viewWidth, (point.y - last.y) * viewHeight) < 1.5) return
  if (activeStroke.points.length < WHITEBOARD_LIMITS.pointsPerStrokeMax)
    activeStroke.points.push(point)
  redraw()
}

function finishStroke(event?: PointerEvent): void {
  const canvas = canvasRef.value
  if (canvas && event && canvas.hasPointerCapture(event.pointerId)) {
    canvas.releasePointerCapture(event.pointerId)
  }
  const changed = Boolean(activeStroke) || erasedDuringDrag
  activeStroke = null
  erasing = false
  erasedDuringDrag = false
  drawing.value = false
  emit('draw-end', changed)
}

function setPenColor(color: string): void {
  penColor.value = color
  eraser.value = false
}

function setPenWidth(width: number): void {
  penWidth.value = width
  eraser.value = false
}

function undo(): void {
  const board = currentBoard.value
  if (!board?.strokes.length) return
  board.strokes.pop()
  touchBoard(board)
  redraw()
  emit('change')
}

/** 清空需要点两下确认：抽屉里不弹系统对话框 */
function clearStrokes(): void {
  const board = currentBoard.value
  if (!board?.strokes.length) return
  if (!clearArmed.value) {
    clearArmed.value = true
    if (clearTimer) clearTimeout(clearTimer)
    clearTimer = setTimeout(() => (clearArmed.value = false), 4000)
    return
  }
  if (clearTimer) clearTimeout(clearTimer)
  clearTimer = null
  clearArmed.value = false
  board.strokes = []
  touchBoard(board)
  redraw()
  emit('change')
}

/** 尺寸变化（抽屉展开、窗口缩放）后重新设置画布并重绘 */
watch(
  () => props.board,
  () => {
    if (props.board) void nextTick(() => setupCanvas())
    else redraw()
  }
)

watch(
  () => currentBoard.value?.ocrText,
  () => redraw()
)

onMounted(() => {
  void nextTick(() => {
    setupCanvas()
    if (canvasWrap.value && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => setupCanvas())
      resizeObserver.observe(canvasWrap.value)
    }
  })
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  if (clearTimer) clearTimeout(clearTimer)
})

defineExpose({ snapshot, redraw })
</script>

<template>
  <div class="canvas-area">
    <div class="canvas-toolbar">
      <div class="tool-group" aria-label="画笔颜色">
        <button
          v-for="color in penColors"
          :key="color"
          type="button"
          class="color-btn"
          :class="{ active: !eraser && penColor === color }"
          :style="{ '--pen': color }"
          :aria-label="`画笔颜色 ${color}`"
          @click="setPenColor(color)"
        />
      </div>
      <div class="tool-group" aria-label="画笔粗细">
        <button
          v-for="width in penWidths"
          :key="width"
          type="button"
          class="width-btn"
          :class="{ active: !eraser && penWidth === width }"
          :aria-label="`画笔粗细 ${width}`"
          @click="setPenWidth(width)"
        >
          <i :style="{ width: `${width + 2}px`, height: `${width + 2}px` }" />
        </button>
      </div>
      <div class="tool-group">
        <button
          type="button"
          class="tool-btn"
          :class="{ active: eraser }"
          @click="eraser = !eraser"
        >
          <span class="tool-dot is-eraser" />橡皮擦
        </button>
        <button type="button" class="tool-btn" @click="undo"><RefreshLeft />撤销</button>
        <button
          type="button"
          class="tool-btn is-danger"
          :class="{ active: clearArmed }"
          @click="clearStrokes"
        >
          <Delete />{{ clearArmed ? '确认清空' : '清空' }}
        </button>
      </div>
      <span class="tool-hint">{{ eraser ? '划过笔画可整笔擦除' : '按住鼠标或触控笔书写' }}</span>
    </div>

    <div ref="canvasWrap" class="canvas-wrap">
      <canvas
        ref="canvasRef"
        class="canvas"
        :class="{ 'is-drawing': drawing }"
        @pointerdown.prevent="onPointerDown"
        @pointermove.prevent="onPointerMove"
        @pointerup="finishStroke"
        @pointercancel="finishStroke"
        @pointerleave="finishStroke"
      />
      <div v-if="!strokes().length" class="canvas-empty">
        <span>在这里书写{{ pageName ? `「${pageName}」的` : '的' }}作业</span>
        <small>每个科目一页，内容自动保存</small>
      </div>
    </div>
  </div>
</template>

<style scoped>
.canvas-area {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  gap: 8px;
}
.canvas-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  flex: none;
}
.tool-group {
  display: flex;
  align-items: center;
  gap: 6px;
}
.color-btn {
  width: 20px;
  height: 20px;
  padding: 0;
  border: 2px solid transparent;
  border-radius: 50%;
  background: var(--pen);
  cursor: pointer;
  box-shadow: 0 0 0 1px var(--drawer-line);
}
.color-btn.active {
  box-shadow: 0 0 0 2px var(--drawer-ink);
}
.width-btn {
  display: grid;
  place-items: center;
  width: 28px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--drawer-line);
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
}
.width-btn i {
  display: block;
  border-radius: 50%;
  background: var(--drawer-ink);
}
.width-btn.active {
  border-color: var(--drawer-accent);
  background: var(--drawer-accent-soft);
}
.tool-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--drawer-line);
  border-radius: 6px;
  background: transparent;
  color: var(--drawer-ink);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.tool-btn svg {
  width: 13px;
  height: 13px;
}
.tool-btn:hover {
  background: var(--drawer-hover);
}
.tool-btn.active {
  border-color: var(--drawer-accent);
  background: var(--drawer-accent-soft);
  color: var(--drawer-accent-ink);
}
.tool-btn.is-danger:hover {
  color: #e5484d;
}
.tool-btn.is-danger.active {
  border-color: #e5484d;
  color: #e5484d;
  background: rgba(229, 72, 77, 0.08);
}
.tool-dot {
  width: 10px;
  height: 10px;
  border-radius: 3px;
  background: var(--drawer-ink);
}
.tool-dot.is-eraser {
  border: 1px solid var(--drawer-ink);
  background: transparent;
  transform: rotate(45deg);
}
.tool-hint {
  margin-left: auto;
  font-size: 12px;
  color: var(--drawer-muted);
}
.canvas-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
  border: 1px solid var(--drawer-line);
  border-radius: 8px;
  background: #ffffff;
  overflow: hidden;
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.06);
}
.canvas {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
  cursor: crosshair;
}
.canvas.is-drawing {
  cursor: default;
}
.canvas-empty {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  pointer-events: none;
  color: #b8b8b8;
}
.canvas-empty span {
  font-size: 18px;
  font-weight: 600;
  letter-spacing: 0.04em;
}
.canvas-empty small {
  font-size: 12px;
}
@media (max-height: 420px) {
  .tool-hint {
    display: none;
  }
}
</style>
