/**
 * 作业白板数据整理。白板按课程各存一份（抽屉里每个科目一页），保存手写笔画与 OCR 文字。
 * 兼容旧版全局白板（{ homework, strokes, updatedAt }），迁移时只保留手写内容。
 */
import type { Course, WhiteboardBoard, WhiteboardData, WhiteboardStroke } from './types'

export const GENERAL_BOARD_NAME = '通用白板'

/** 通用白板在页面列表 / 路由参数中的键 */
export const GENERAL_BOARD_KEY = 'general'

/**
 * 白板数据上限。放在这个不依赖 zod 的模块里，
 * 这样挂件（不引入 zod / Element Plus）也能引用同一份限制。
 */
export const WHITEBOARD_LIMITS = {
  boardsMax: 200,
  strokesMax: 2000,
  pointsPerStrokeMax: 3000
} as const

export function createEmptyBoard(courseId: string | null, courseName: string): WhiteboardBoard {
  return {
    courseId,
    courseName,
    strokes: [],
    ocrText: '',
    ocrUpdatedAt: null,
    ocrOverlay: false,
    updatedAt: new Date().toISOString()
  }
}

export function createEmptyWhiteboard(): WhiteboardData {
  return {
    boards: [createEmptyBoard(null, GENERAL_BOARD_NAME)],
    updatedAt: new Date().toISOString()
  }
}

/** 按课程查找白板；null 为通用白板 */
export function findBoard(
  data: WhiteboardData,
  courseId: string | null
): WhiteboardBoard | undefined {
  return data.boards.find((board) => board.courseId === courseId)
}

/**
 * 找到或创建某个科目的白板（直接写入 data 的 boards 数组）。
 * 只改内存，持久化由调用方在内容变化后统一保存，避免浏览页面就产生空数据。
 */
export function ensureBoard(
  data: WhiteboardData,
  courseId: string | null,
  courseName: string
): WhiteboardBoard {
  let board = findBoard(data, courseId)
  if (!board) {
    board = createEmptyBoard(courseId, courseName)
    data.boards.push(board)
  }
  return board
}

/** 写入 / 校验时允许旧数据缺少 OCR 字段 */
export interface WhiteboardBoardInput extends Omit<
  WhiteboardBoard,
  'ocrText' | 'ocrUpdatedAt' | 'ocrOverlay'
> {
  ocrText?: string
  ocrUpdatedAt?: string | null
  ocrOverlay?: boolean
}

export interface WhiteboardDataInput {
  boards: WhiteboardBoardInput[]
  updatedAt: string
}

/** 旧版白板数据：全局一份手写笔画 */
export interface LegacyWhiteboard {
  homework?: unknown
  strokes?: WhiteboardStroke[]
  updatedAt?: string
}

/** 把旧版全局手写内容迁移到通用白板；旧的作业文字按“只保留手写白板”的要求丢弃 */
export function migrateLegacyWhiteboard(
  legacy: LegacyWhiteboard,
  courses: readonly Course[] = []
): WhiteboardData {
  const now = new Date().toISOString()
  const general = createEmptyBoard(null, GENERAL_BOARD_NAME)
  general.strokes = Array.isArray(legacy.strokes) ? legacy.strokes : []
  general.updatedAt = legacy.updatedAt ?? now
  return normalizeWhiteboard({ boards: [general], updatedAt: legacy.updatedAt ?? now }, courses)
}

/** 合并重复课程白板、同步课程名称、补齐 OCR 字段，并保证至少存在一块通用白板 */
export function normalizeWhiteboard(
  data: WhiteboardDataInput,
  courses: readonly Course[] = []
): WhiteboardData {
  const courseById = new Map(courses.map((course) => [course.id, course]))
  const merged = new Map<string, WhiteboardBoard>()

  for (const board of Array.isArray(data.boards) ? data.boards : []) {
    const key = board.courseId ?? GENERAL_BOARD_KEY
    const course = board.courseId ? courseById.get(board.courseId) : null
    const courseName =
      board.courseId === null ? GENERAL_BOARD_NAME : (course?.name ?? board.courseName)
    const ocrText = typeof board.ocrText === 'string' ? board.ocrText : ''
    const normalized: WhiteboardBoard = {
      courseId: board.courseId,
      courseName,
      strokes: Array.isArray(board.strokes) ? board.strokes : [],
      ocrText,
      ocrUpdatedAt: typeof board.ocrUpdatedAt === 'string' ? board.ocrUpdatedAt : null,
      // 旧数据没有覆盖开关；空文字不显示空覆盖层
      ocrOverlay: board.ocrOverlay === true && ocrText.trim().length > 0,
      updatedAt: board.updatedAt
    }
    const existing = merged.get(key)
    if (!existing) {
      merged.set(key, normalized)
      continue
    }
    // 并发保存出现重复时合并笔画与文字，至少不丢内容
    existing.strokes.push(...normalized.strokes)
    if (normalized.ocrText.length > existing.ocrText.length) existing.ocrText = normalized.ocrText
    existing.ocrUpdatedAt = laterTime(existing.ocrUpdatedAt, normalized.ocrUpdatedAt)
    existing.ocrOverlay = existing.ocrOverlay || normalized.ocrOverlay
    existing.updatedAt = laterTime(existing.updatedAt, normalized.updatedAt) ?? existing.updatedAt
  }

  if (!merged.has(GENERAL_BOARD_KEY)) {
    merged.set(GENERAL_BOARD_KEY, createEmptyBoard(null, GENERAL_BOARD_NAME))
  }

  return {
    boards: [...merged.values()].sort((a, b) => {
      if (a.courseId === null) return -1
      if (b.courseId === null) return 1
      return a.courseName.localeCompare(b.courseName, 'zh-Hans-CN')
    }),
    updatedAt: data.updatedAt ?? new Date().toISOString()
  }
}

function laterTime(a: string | null, b: string | null): string | null {
  if (!a) return b
  if (!b) return a
  return a >= b ? a : b
}
