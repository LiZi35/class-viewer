import { describe, expect, it } from 'vitest'
import type { Course, WhiteboardBoard, WhiteboardData } from '@shared/types'
import {
  GENERAL_BOARD_NAME,
  createEmptyBoard,
  createEmptyWhiteboard,
  ensureBoard,
  findBoard,
  migrateLegacyWhiteboard,
  normalizeWhiteboard
} from '@shared/whiteboard'

const course: Course = {
  id: 'course-1',
  name: '数学',
  teacher: '李老师',
  room: '301',
  color: '#4F8EF7',
  note: '',
  autoExpandWhiteboard: false
}

function board(overrides: Partial<WhiteboardBoard> = {}): WhiteboardBoard {
  return {
    courseId: course.id,
    courseName: '数学',
    strokes: [],
    ocrText: '',
    ocrUpdatedAt: null,
    ocrOverlay: false,
    updatedAt: '2026-11-23T08:00:00.000Z',
    ...overrides
  }
}

describe('白板数据', () => {
  it('新建白板包含 OCR 字段与通用页', () => {
    expect(createEmptyBoard(null, GENERAL_BOARD_NAME)).toMatchObject({
      courseId: null,
      courseName: GENERAL_BOARD_NAME,
      strokes: [],
      ocrText: '',
      ocrUpdatedAt: null,
      ocrOverlay: false
    })
    const data = createEmptyWhiteboard()
    expect(data.boards).toHaveLength(1)
    expect(data.boards[0].courseId).toBeNull()
  })

  it('旧数据缺少 OCR 字段时补空值，课程改名后同步页面名称', () => {
    const legacy = {
      boards: [
        {
          courseId: course.id,
          courseName: '旧名称',
          strokes: [],
          updatedAt: '2026-11-23T08:00:00.000Z'
        } as unknown as WhiteboardBoard
      ],
      updatedAt: '2026-11-23T08:00:00.000Z'
    }
    const data = normalizeWhiteboard(legacy, [{ ...course, name: '高等数学' }])
    const math = data.boards.find((item) => item.courseId === course.id)
    expect(math?.courseName).toBe('高等数学')
    expect(math?.ocrText).toBe('')
    expect(math?.ocrUpdatedAt).toBeNull()
    expect(math?.ocrOverlay).toBe(false)
    // 始终保留一块通用白板
    expect(data.boards[0].courseName).toBe(GENERAL_BOARD_NAME)
  })

  it('合并重复课程白板：笔画拼接，保留更长的识别文字', () => {
    const data: WhiteboardData = {
      boards: [
        board({
          ocrText: '数学作业',
          ocrUpdatedAt: '2026-11-23T08:00:00.000Z',
          ocrOverlay: true,
          strokes: [{ color: '#111111', width: 2, points: [{ x: 0.1, y: 0.1 }] }]
        }),
        board({
          ocrText: '数学作业 第 3 页',
          ocrUpdatedAt: '2026-11-23T09:00:00.000Z',
          updatedAt: '2026-11-23T09:00:00.000Z'
        }),
        board({ courseId: null, courseName: GENERAL_BOARD_NAME })
      ],
      updatedAt: '2026-11-23T09:00:00.000Z'
    }
    const next = normalizeWhiteboard(data, [course])
    const math = next.boards.find((item) => item.courseId === course.id)
    expect(next.boards).toHaveLength(2)
    expect(math?.strokes).toHaveLength(1)
    expect(math?.ocrText).toBe('数学作业 第 3 页')
    expect(math?.ocrUpdatedAt).toBe('2026-11-23T09:00:00.000Z')
    expect(math?.ocrOverlay).toBe(true)
    expect(math?.updatedAt).toBe('2026-11-23T09:00:00.000Z')
  })

  it('按科目查找与创建白板，不重复创建', () => {
    const data = createEmptyWhiteboard()
    expect(findBoard(data, course.id)).toBeUndefined()
    const created = ensureBoard(data, course.id, course.name)
    expect(data.boards).toContain(created)
    expect(ensureBoard(data, course.id, course.name)).toBe(created)
    expect(findBoard(data, null)?.courseName).toBe(GENERAL_BOARD_NAME)
  })

  it('旧版全局白板迁移为通用白板，只保留手写内容', () => {
    const migrated = migrateLegacyWhiteboard(
      {
        homework: [{ text: '已移除的作业文字' }],
        strokes: [{ color: '#111111', width: 2, points: [{ x: 0.5, y: 0.5 }] }],
        updatedAt: '2026-11-20T10:00:00.000Z'
      },
      [course]
    )
    expect(migrated.boards).toHaveLength(1)
    expect(migrated.boards[0].courseId).toBeNull()
    expect(migrated.boards[0].strokes).toHaveLength(1)
    expect(migrated.boards[0].ocrText).toBe('')
  })
})
