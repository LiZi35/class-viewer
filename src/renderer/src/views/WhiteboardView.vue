<script setup lang="ts">
/**
 * 纯手写作业白板：每门课程各有一块独立的画布，只保存手写内容。
 * 自动展开仅由课程编辑中的“自动展开白板”开关触发。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Brush, Delete, Notebook, RefreshLeft } from '@element-plus/icons-vue'
import type { WhiteboardBoard, WhiteboardPoint, WhiteboardStroke } from '@shared/types'
import { LIMITS } from '@shared/validation'
import { GENERAL_BOARD_NAME, createEmptyBoard } from '@shared/whiteboard'
import { shouldAutoExpandWhiteboard } from '@shared/structure'
import { useScheduleStore } from '@renderer/stores/schedule'
import { useWhiteboardStore } from '@renderer/stores/whiteboard'
import { useCurrentLesson } from '@renderer/composables/useCurrentLesson'
import { getApi, unwrap } from '@renderer/api'
import { dayjs } from '@renderer/utils/date'

defineProps<{ standalone?: boolean }>()

const schedule = useScheduleStore()
const whiteboard = useWhiteboardStore()
const { now, status } = useCurrentLesson()

const GENERAL_KEY = 'general'
const activeKey = ref(GENERAL_KEY)
const courseById = computed(() => new Map(schedule.courses.map((course) => [course.id, course])))
const courses = computed(() =>
  [...schedule.courses].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
)
const orphanBoards = computed(() =>
  whiteboard.data.boards.filter(
    (board) => board.courseId !== null && !courseById.value.has(board.courseId)
  )
)
const activeBoard = computed<WhiteboardBoard | null>(() => {
  const courseId = activeKey.value === GENERAL_KEY ? null : activeKey.value
  return (
    whiteboard.data.boards.find((board) => board.courseId === courseId) ??
    whiteboard.data.boards.find((board) => board.courseId === null) ??
    null
  )
})
function boardStrokes(): WhiteboardStroke[] {
  return activeBoard.value?.strokes ?? []
}

const currentLesson = computed(() => status.value.current?.lesson ?? null)
const autoExpanded = computed(() => {
  const lesson = currentLesson.value
  if (!lesson) return false
  return shouldAutoExpandWhiteboard(lesson, { courses: schedule.courses })
})
const lessonSummary = computed(() => {
  const lesson = currentLesson.value
  if (status.value.phase === 'in-class' && lesson) {
    return `正在上「${lesson.name}」 · ${lesson.start}–${lesson.end}`
  }
  if (status.value.phase === 'break' && status.value.next) {
    return `课间 · 下一节 ${status.value.next.lesson.name} ${status.value.next.lesson.start}`
  }
  if (status.value.phase === 'before-class' && status.value.next) {
    return `今天第一节 ${status.value.next.lesson.name} ${status.value.next.lesson.start}`
  }
  if (status.value.phase === 'finished') return '今天的课程已结束'
  if (status.value.phase === 'no-lesson-today') return '今天没有课程'
  return '还没有课程'
})

function courseNameOf(courseId: string | null): string {
  if (!courseId) return GENERAL_BOARD_NAME
  return courseById.value.get(courseId)?.name ?? '已删除课程'
}

function ensureBoard(courseId: string | null): WhiteboardBoard {
  let board = whiteboard.data.boards.find((item) => item.courseId === courseId)
  if (!board) {
    board = createEmptyBoard(courseId, courseNameOf(courseId))
    whiteboard.data.boards.push(board)
    scheduleSave(0)
  }
  return board
}

function selectBoard(courseId: string | null): void {
  const key = courseId ?? GENERAL_KEY
  if (key !== GENERAL_KEY && !courseById.value.has(key)) {
    const existing = whiteboard.data.boards.some((board) => board.courseId === key)
    if (!existing) {
      activeKey.value = GENERAL_KEY
      return
    }
  }
  activeKey.value = key
  ensureBoard(courseId)
  redraw()
}

function onBoardChange(value: unknown): void {
  const key = typeof value === 'string' ? value : GENERAL_KEY
  selectBoard(key === GENERAL_KEY ? null : key)
}

async function openWindow(): Promise<void> {
  try {
    await unwrap(getApi().openWhiteboard())
  } catch (error) {
    ElMessage.error((error as Error).message)
  }
}

// 自动展开时主进程会指定课程；初次打开也可以通过 URL 指定
const stopSelect = window.api?.onWhiteboardSelectBoard((courseId) => selectBoard(courseId))

/* ------------------------------ 画布 ------------------------------ */

const canvasRef = ref<HTMLCanvasElement>()
const canvasWrap = ref<HTMLDivElement>()
const penColors = ['#111111', '#E5484D', '#4F8EF7', '#2BB673', '#F5A524', '#8E6CEF'] as const
const penWidths = [2, 4, 8] as const
const penColor = ref<string>(penColors[0])
const penWidth = ref<number>(4)
const eraser = ref(false)
const drawing = ref(false)

let activeStroke: WhiteboardStroke | null = null
let erasing = false
let erasedDuringDrag = false
let viewWidth = 1
let viewHeight = 1
let resizeObserver: ResizeObserver | null = null
let saveTimer: ReturnType<typeof setTimeout> | null = null

const savedLabel = computed(() => {
  if (whiteboard.saving) return '保存中…'
  if (!whiteboard.savedAt) return '尚未保存'
  return `已保存 ${dayjs(whiteboard.savedAt).format('HH:mm:ss')}`
})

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
  const context = canvas.getContext('2d')
  if (!context) return
  context.setTransform(dpr, 0, 0, dpr, 0, 0)
  redraw()
}

function drawStroke(stroke: WhiteboardStroke): void {
  const canvas = canvasRef.value
  const context = canvas?.getContext('2d')
  if (!context || !stroke.points.length) return
  context.save()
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
    context.restore()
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
  context.restore()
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
  for (const stroke of boardStrokes()) drawStroke(stroke)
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

function touchBoard(): void {
  if (activeBoard.value) activeBoard.value.updatedAt = new Date().toISOString()
}

function eraseAt(point: WhiteboardPoint): boolean {
  const board = activeBoard.value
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
    touchBoard()
    redraw()
  }
  return changed
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0) return
  const canvas = canvasRef.value
  if (!canvas) return
  canvas.setPointerCapture(event.pointerId)
  const point = pointFromEvent(event)
  if (eraser.value) {
    erasing = true
    erasedDuringDrag = eraseAt(point)
    return
  }
  const board = activeBoard.value ?? ensureBoard(null)
  const stroke: WhiteboardStroke = {
    color: penColor.value,
    width: penWidth.value,
    points: [point]
  }
  board.strokes.push(stroke)
  touchBoard()
  activeStroke = stroke
  drawing.value = true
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
  if (activeStroke.points.length < LIMITS.pointsPerStrokeMax) activeStroke.points.push(point)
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
  if (changed) scheduleSave(400)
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
  const board = activeBoard.value
  if (!board?.strokes.length) return
  board.strokes.pop()
  touchBoard()
  redraw()
  scheduleSave(0)
}

async function clearStrokes(): Promise<void> {
  const board = activeBoard.value
  if (!board?.strokes.length) return
  try {
    await ElMessageBox.confirm(
      `清空「${courseNameOf(board.courseId)}」上的手写内容？`,
      '清空画板',
      {
        type: 'warning',
        confirmButtonText: '清空',
        cancelButtonText: '取消'
      }
    )
  } catch {
    return
  }
  board.strokes = []
  touchBoard()
  redraw()
  scheduleSave(0)
}

/* ------------------------------ 保存 ------------------------------ */

function scheduleSave(delay: number): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    void saveNow()
  }, delay)
}

async function saveNow(): Promise<void> {
  try {
    await whiteboard.save()
  } catch (error) {
    ElMessage.error(`白板保存失败：${(error as Error).message}`)
  }
}

watch(
  () => whiteboard.data,
  () => redraw()
)

watch(activeKey, () => {
  ensureBoard(activeKey.value === GENERAL_KEY ? null : activeKey.value)
  redraw()
})

onMounted(() => {
  const boardParam = new URLSearchParams(location.search).get('board')
  const initialCourseId =
    boardParam === GENERAL_KEY
      ? null
      : boardParam
        ? boardParam
        : (currentLesson.value?.courseId ?? null)
  selectBoard(initialCourseId)
  void nextTick(() => {
    setupCanvas()
    if (canvasWrap.value) {
      resizeObserver = new ResizeObserver(() => setupCanvas())
      resizeObserver.observe(canvasWrap.value)
    }
  })
})

onBeforeUnmount(() => {
  stopSelect?.()
  resizeObserver?.disconnect()
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
    void saveNow()
  }
})
</script>

<template>
  <div class="whiteboard-view">
    <header class="wb-head">
      <div class="wb-title">
        <span class="wb-icon"><Notebook /></span>
        <div>
          <h1>作业白板</h1>
          <p>
            <span>{{ dayjs(now).format('M月D日 dddd') }}</span>
            <span class="sep">·</span>
            <span>{{ lessonSummary }}</span>
          </p>
        </div>
      </div>
      <div class="wb-actions">
        <el-tag v-if="autoExpanded" size="small" type="success" round>当前课程自动展开</el-tag>
        <el-select v-model="activeKey" class="board-select" size="small" @change="onBoardChange">
          <el-option :label="GENERAL_BOARD_NAME" :value="GENERAL_KEY" />
          <el-option
            v-for="course in courses"
            :key="course.id"
            :label="course.name"
            :value="course.id"
          />
          <el-option
            v-for="board in orphanBoards"
            :key="board.courseId!"
            :label="`${board.courseName}（课程已删除）`"
            :value="board.courseId!"
          />
        </el-select>
        <el-button v-if="!standalone" :icon="Notebook" @click="openWindow">独立窗口</el-button>
      </div>
    </header>

    <section class="board">
      <div class="board-toolbar">
        <div class="tool-group">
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
        <div class="tool-group">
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
          <el-button
            size="small"
            :type="eraser ? 'primary' : 'default'"
            :icon="Brush"
            @click="eraser = !eraser"
          >
            橡皮擦
          </el-button>
          <el-button size="small" :icon="RefreshLeft" @click="undo">撤销</el-button>
          <el-button size="small" :icon="Delete" @click="clearStrokes">清空画板</el-button>
        </div>
        <span class="save-state">{{ savedLabel }}</span>
        <span class="board-hint">
          {{ eraser ? '划过笔画可整笔擦除' : '按住鼠标或触控笔书写' }}
        </span>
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
        <div v-if="!boardStrokes().length" class="canvas-empty">
          <span>在这里书写</span>
          <small>每门课程的白板互相独立，内容自动保存</small>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.whiteboard-view {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  padding: 16px 18px;
  overflow: hidden;
}
.wb-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex: none;
}
.wb-title {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.wb-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  flex: none;
  border-radius: 10px;
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}
.wb-icon svg {
  width: 22px;
  height: 22px;
}
.wb-title h1 {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
}
.wb-title p {
  margin: 3px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.wb-title .sep {
  margin: 0 6px;
}
.wb-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.board-select {
  width: 150px;
}
.board {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  padding: 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
  background: var(--el-fill-color-lighter);
}
.board-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  flex: none;
  padding: 2px 2px 10px;
}
.tool-group {
  display: flex;
  align-items: center;
  gap: 6px;
}
.color-btn {
  width: 22px;
  height: 22px;
  padding: 0;
  border: 2px solid transparent;
  border-radius: 50%;
  background: var(--pen);
  cursor: pointer;
  box-shadow: 0 0 0 1px var(--el-border-color);
}
.color-btn.active {
  border-color: var(--panel-bg);
  box-shadow: 0 0 0 2px var(--el-text-color-primary);
}
.width-btn {
  display: grid;
  place-items: center;
  width: 30px;
  height: 26px;
  padding: 0;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  background: var(--panel-bg);
  cursor: pointer;
}
.width-btn i {
  display: block;
  border-radius: 50%;
  background: var(--el-text-color-primary);
}
.width-btn.active {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.save-state,
.board-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.board-hint {
  margin-left: auto;
}
.canvas-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
  border: 1px solid var(--el-border-color);
  border-radius: 10px;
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
  font-size: 22px;
  font-weight: 600;
  letter-spacing: 0.06em;
}
.canvas-empty small {
  font-size: 12px;
}
@media (max-width: 760px) {
  .wb-actions {
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  .board-hint {
    display: none;
  }
}
</style>
