import { describe, expect, it } from 'vitest'
import {
  EXPORT_FORMAT,
  buildExportFile,
  findAllConflicts,
  findConflictsFor,
  isOverlapping,
  lessonInputSchema,
  ocrBoardRequestSchema,
  ocrImageDataUrlSchema,
  parseScheduleImport,
  settingsPatchSchema,
  whiteboardSchema
} from '@shared/validation'
import { OCR_TEXT_MAX } from '@shared/ocr'
import { DEFAULT_SETTINGS, createSampleSchedule } from '@shared/defaults'
import { lesson } from './helpers'

let n = 0
const createId = (): string => `new-${++n}`

describe('课程时间冲突', () => {
  it('首尾相接的连堂不算冲突，重叠才算', () => {
    const a = lesson(1, '08:00', '08:45')
    expect(isOverlapping(a, lesson(1, '08:45', '09:30'))).toBe(false)
    expect(isOverlapping(a, lesson(1, '07:00', '08:00'))).toBe(false)
    expect(isOverlapping(a, lesson(1, '08:44', '09:30'))).toBe(true)
    expect(isOverlapping(a, lesson(1, '08:10', '08:20'))).toBe(true)
    expect(isOverlapping(a, lesson(2, '08:00', '08:45'))).toBe(false)
  })

  it('编辑课程时排除自身', () => {
    const a = lesson(1, '08:00', '08:45', 'A')
    const b = lesson(1, '09:00', '09:45', 'B')
    expect(findConflictsFor({ ...a, end: '08:50' }, [a, b])).toEqual([])
    expect(findConflictsFor({ ...a, end: '09:10' }, [a, b])).toEqual([b])
    expect(findConflictsFor({ weekday: 1, start: '08:30', end: '08:40' }, [a, b])).toEqual([a])
  })

  it('找出整张课表的所有冲突', () => {
    const list = [
      lesson(1, '08:00', '09:00'),
      lesson(1, '08:30', '09:30'),
      lesson(1, '09:30', '10:00')
    ]
    expect(findAllConflicts(list)).toHaveLength(1)
  })

  it('示例数据没有冲突', () => {
    expect(findAllConflicts(createSampleSchedule(createId).lessons)).toEqual([])
  })
})

describe('lessonInputSchema', () => {
  const valid = {
    name: ' 数学 ',
    teacher: '李老师',
    room: '301',
    weekday: 1,
    start: '08:00',
    end: '08:45',
    color: '#4F8EF7',
    note: ''
  }
  it('合法输入通过并去除首尾空格', () => {
    const r = lessonInputSchema.safeParse(valid)
    expect(r.success).toBe(true)
    expect(r.data?.name).toBe('数学')
  })
  it('拒绝开始时间晚于或等于结束时间', () => {
    expect(lessonInputSchema.safeParse({ ...valid, start: '09:00', end: '08:00' }).success).toBe(
      false
    )
    expect(lessonInputSchema.safeParse({ ...valid, end: '08:00' }).success).toBe(false)
  })
  it('拒绝非法字段', () => {
    expect(lessonInputSchema.safeParse({ ...valid, name: '  ' }).success).toBe(false)
    expect(lessonInputSchema.safeParse({ ...valid, weekday: 8 }).success).toBe(false)
    expect(lessonInputSchema.safeParse({ ...valid, start: '8:00' }).success).toBe(false)
    expect(lessonInputSchema.safeParse({ ...valid, end: '24:00' }).success).toBe(false)
    expect(lessonInputSchema.safeParse({ ...valid, color: 'red' }).success).toBe(false)
  })
})

describe('settingsPatchSchema', () => {
  it('允许局部更新，拒绝未知字段与越界值', () => {
    expect(settingsPatchSchema.safeParse({ theme: 'light' }).success).toBe(true)
    expect(settingsPatchSchema.safeParse({ ...DEFAULT_SETTINGS }).success).toBe(true)
    expect(settingsPatchSchema.safeParse({ hack: true }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ opacity: 0.1 }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ widgetSize: 'huge' }).success).toBe(false)
  })

  it('OCR 设置：允许局部更新，拒绝非法引擎与接口地址', () => {
    expect(
      settingsPatchSchema.safeParse({
        ocrEngine: 'custom',
        ocrEndpoint: 'https://example.com/ocr',
        ocrApiKey: 'secret',
        ocrLanguage: 'zh-Hans-CN'
      }).success
    ).toBe(true)
    expect(settingsPatchSchema.safeParse({ ocrEngine: 'other' }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ ocrEndpoint: 'ftp://example.com' }).success).toBe(false)
  })

  it('只传部分字段时不会把其他设置重置为默认值', () => {
    const parsed = settingsPatchSchema.safeParse({ theme: 'dark' })
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data).toEqual({ theme: 'dark' })
  })
})

describe('白板与 OCR 入参校验', () => {
  const baseBoard = {
    courseId: 'course-1',
    courseName: '数学',
    strokes: [],
    updatedAt: '2026-11-23T08:00:00.000Z'
  }
  const wrapper = (board: Record<string, unknown>): unknown => ({
    boards: [{ ...baseBoard, ...board }],
    updatedAt: '2026-11-23T08:00:00.000Z'
  })

  it('旧的缺少 OCR 字段的白板仍然合法，新数据可带识别文字', () => {
    expect(whiteboardSchema.safeParse(wrapper({})).success).toBe(true)
    expect(
      whiteboardSchema.safeParse(
        wrapper({
          ocrText: '数学作业：第 3 页',
          ocrUpdatedAt: '2026-11-23T09:00:00.000Z',
          ocrOverlay: true
        })
      ).success
    ).toBe(true)
    expect(
      whiteboardSchema.safeParse(wrapper({ ocrText: '数学作业', ocrOverlay: 'yes' })).success
    ).toBe(false)
  })

  it('拒绝超长的 OCR 文字', () => {
    expect(
      whiteboardSchema.safeParse(wrapper({ ocrText: 'x'.repeat(OCR_TEXT_MAX + 1) })).success
    ).toBe(false)
  })

  it('OCR 图片 data URL 仅接受图片类型', () => {
    expect(ocrImageDataUrlSchema.safeParse('data:image/png;base64,iVBORw0KGgo=').success).toBe(true)
    expect(ocrImageDataUrlSchema.safeParse('data:image/jpeg;base64,/9j/4AAQ').success).toBe(true)
    expect(ocrImageDataUrlSchema.safeParse('data:text/plain;base64,aGVsbG8=').success).toBe(false)
    expect(ocrImageDataUrlSchema.safeParse('hello').success).toBe(false)
  })

  it('识别一页白板的入参需要合法截图与笔画', () => {
    const image = 'data:image/png;base64,iVBORw0KGgo='
    expect(
      ocrBoardRequestSchema.safeParse({
        image,
        strokes: [{ points: [{ x: 0.1, y: 0.2 }] }]
      }).success
    ).toBe(true)
    expect(ocrBoardRequestSchema.safeParse({ image, strokes: [] }).success).toBe(true)
    expect(ocrBoardRequestSchema.safeParse({ image, strokes: [{ points: [] }] }).success).toBe(
      false
    )
    expect(ocrBoardRequestSchema.safeParse({ image: 'x', strokes: [] }).success).toBe(false)
    expect(
      ocrBoardRequestSchema.safeParse({
        image,
        strokes: [{ points: [{ x: 1.5, y: 0 }] }]
      }).success
    ).toBe(false)
  })
})

describe('parseScheduleImport', () => {
  const sample = createSampleSchedule(createId)

  it('导出文件可以原样导入', () => {
    const file = buildExportFile({ ...sample, semesterStart: '2026-09-01' }, new Date())
    expect(file.format).toBe(EXPORT_FORMAT)
    const r = parseScheduleImport(JSON.stringify(file), createId)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.data.lessons).toHaveLength(sample.lessons.length)
      expect(r.data.semesterStart).toBe('2026-09-01')
    }
  })

  it('仍可导入旧项目名导出的文件', () => {
    const file = JSON.parse(JSON.stringify(buildExportFile(sample, new Date()))) as Record<
      string,
      unknown
    >
    file.format = 'classroom-timetable'
    const r = parseScheduleImport(JSON.stringify(file), createId)
    expect(r.ok).toBe(true)
  })

  it('允许省略 id，并修复重复 id', () => {
    const r = parseScheduleImport(
      JSON.stringify({
        lessons: [
          {
            name: 'A',
            teacher: '',
            room: '',
            weekday: 1,
            start: '08:00',
            end: '08:45',
            color: '#000000',
            note: ''
          },
          {
            id: 'x',
            name: 'B',
            teacher: '',
            room: '',
            weekday: 1,
            start: '09:00',
            end: '09:45',
            color: '#000000',
            note: ''
          },
          {
            id: 'x',
            name: 'C',
            teacher: '',
            room: '',
            weekday: 2,
            start: '09:00',
            end: '09:45',
            color: '#000000',
            note: ''
          }
        ]
      }),
      createId
    )
    expect(r.ok).toBe(true)
    if (r.ok) {
      const ids = r.data.lessons.map((l) => l.id)
      expect(new Set(ids).size).toBe(3)
      expect(ids).toContain('x')
      expect(r.data.semesterStart).toBeNull()
    }
  })

  it('非 JSON、结构错误、格式标记错误、时间冲突都会失败', () => {
    expect(parseScheduleImport('not json', createId)).toMatchObject({ ok: false })
    expect(parseScheduleImport('{"lessons": "x"}', createId)).toMatchObject({ ok: false })
    expect(parseScheduleImport('{"format":"other","lessons":[]}', createId)).toMatchObject({
      ok: false
    })
    const conflict = parseScheduleImport(
      JSON.stringify({
        lessons: [
          {
            name: 'A',
            teacher: '',
            room: '',
            weekday: 1,
            start: '08:00',
            end: '09:00',
            color: '#000000',
            note: ''
          },
          {
            name: 'B',
            teacher: '',
            room: '',
            weekday: 1,
            start: '08:30',
            end: '09:30',
            color: '#000000',
            note: ''
          }
        ]
      }),
      createId
    )
    expect(conflict.ok).toBe(false)
    if (!conflict.ok) expect(conflict.error).toContain('冲突')
  })
})
