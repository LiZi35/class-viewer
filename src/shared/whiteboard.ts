/**
 * 手写白板数据整理。白板按课程各存一份，只保存手写笔画。
 * 兼容旧版全局白板（{ homework, strokes, updatedAt }），迁移时只保留手写内容。
 */
import type { Course, WhiteboardBoard, WhiteboardData, WhiteboardStroke } from './types'

export const GENERAL_BOARD_NAME = '通用白板'

export function createEmptyBoard(courseId: string | null, courseName: string): WhiteboardBoard {
  return {
    courseId,
    courseName,
    strokes: [],
    updatedAt: new Date().toISOString()
  }
}

export function createEmptyWhiteboard(): WhiteboardData {
  return {
    boards: [createEmptyBoard(null, GENERAL_BOARD_NAME)],
    updatedAt: new Date().toISOString()
  }
}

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

/** 合并重复课程白板、同步课程名称，并保证至少存在一块通用白板 */
export function normalizeWhiteboard(
  data: WhiteboardData,
  courses: readonly Course[] = []
): WhiteboardData {
  const courseById = new Map(courses.map((course) => [course.id, course]))
  const merged = new Map<string, WhiteboardBoard>()

  for (const board of Array.isArray(data.boards) ? data.boards : []) {
    const key = board.courseId ?? 'general'
    const course = board.courseId ? courseById.get(board.courseId) : null
    const courseName =
      board.courseId === null ? GENERAL_BOARD_NAME : (course?.name ?? board.courseName)
    const existing = merged.get(key)
    if (!existing) {
      merged.set(key, {
        ...board,
        courseId: board.courseId,
        courseName,
        strokes: Array.isArray(board.strokes) ? board.strokes : []
      })
      continue
    }
    // 并发保存出现重复时合并笔画，至少不丢内容
    existing.strokes.push(...(Array.isArray(board.strokes) ? board.strokes : []))
    existing.updatedAt = board.updatedAt > existing.updatedAt ? board.updatedAt : existing.updatedAt
  }

  if (!merged.has('general')) {
    merged.set('general', createEmptyBoard(null, GENERAL_BOARD_NAME))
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
