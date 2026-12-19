/**
 * 数据校验：时间表、课程定义、课程表、白板、设置、导入文件。
 * 主进程以此作为 IPC 入参的权威校验；渲染进程表单复用其中的冲突检测，保证规则一致。
 */
import { z } from 'zod'
import type { AppSettings, Course, Lesson, ScheduleData, TimeSlot } from './types'
import { describeConflicts, findAllConflicts } from './conflicts'
import { OCR_IMAGE_DATA_URL_MAX, OCR_IMAGE_DATA_URL_PATTERN, OCR_TEXT_MAX } from './ocr'
import { WHITEBOARD_LIMITS } from './whiteboard'
import { TIME_PATTERN, timeToMinutes } from './time'
import { findTimeSlotConflict, normalizeSchedule } from './structure'

// 冲突检测函数不依赖 zod，单独放在 conflicts.ts，这里重新导出方便主进程使用
export { describeConflicts, findAllConflicts, findConflictsFor, isOverlapping } from './conflicts'

export { OCR_TEXT_MAX } from './ocr'

export const LIMITS = {
  nameMax: 40,
  teacherMax: 20,
  roomMax: 30,
  noteMax: 200,
  slotNameMax: 20,
  lessonsMax: 500,
  timeSlotsMax: 40,
  coursesMax: 200,
  whiteboardBoardsMax: WHITEBOARD_LIMITS.boardsMax,
  strokesMax: WHITEBOARD_LIMITS.strokesMax,
  pointsPerStrokeMax: WHITEBOARD_LIMITS.pointsPerStrokeMax,
  ocrTextMax: OCR_TEXT_MAX,
  ocrEndpointMax: 300,
  ocrApiKeyMax: 200,
  ocrLanguageMax: 20,
  importFileBytes: 2 * 1024 * 1024
} as const

const timeSchema = z.string().regex(TIME_PATTERN, '时间格式应为 HH:mm')
const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, '颜色格式应为 #RRGGBB')
const weekdaySchema = z.literal([1, 2, 3, 4, 5, 6, 7], '星期取值应为 1~7')

const startBeforeEnd = (item: { start: string; end: string }): boolean =>
  timeToMinutes(item.start) < timeToMinutes(item.end)
const startBeforeEndIssue = { message: '开始时间必须早于结束时间', path: ['end'] }

/* ------------------------------ 时间表 ------------------------------ */

const timeSlotFields = {
  name: z
    .string()
    .trim()
    .min(1, '请填写节次名称')
    .max(LIMITS.slotNameMax, `节次名称不超过 ${LIMITS.slotNameMax} 个字符`),
  start: timeSchema,
  end: timeSchema
}

export const timeSlotInputSchema = z
  .object({
    id: z.string().min(1).max(64).optional(),
    ...timeSlotFields
  })
  .refine(startBeforeEnd, startBeforeEndIssue)

export const timeSlotSchema = z
  .object({
    id: z.string().min(1).max(64),
    ...timeSlotFields
  })
  .refine(startBeforeEnd, startBeforeEndIssue)

/* ------------------------------ 课程定义 ------------------------------ */

const courseFields = {
  name: z
    .string()
    .trim()
    .min(1, '请填写课程名称')
    .max(LIMITS.nameMax, `课程名称不超过 ${LIMITS.nameMax} 个字符`),
  teacher: z.string().trim().max(LIMITS.teacherMax, `教师名称不超过 ${LIMITS.teacherMax} 个字符`),
  room: z.string().trim().max(LIMITS.roomMax, `教室不超过 ${LIMITS.roomMax} 个字符`),
  color: colorSchema,
  note: z.string().trim().max(LIMITS.noteMax, `备注不超过 ${LIMITS.noteMax} 个字符`),
  autoExpandWhiteboard: z.boolean().default(false)
}

export const courseInputSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  ...courseFields
})

export const courseSchema = z.object({
  id: z.string().min(1).max(64),
  ...courseFields
})

/* ------------------------------ 课程表 ------------------------------ */

const lessonFields = {
  name: z
    .string()
    .trim()
    .min(1, '请填写课程名称')
    .max(LIMITS.nameMax, `课程名称不超过 ${LIMITS.nameMax} 个字符`),
  teacher: z.string().trim().max(LIMITS.teacherMax, `教师名称不超过 ${LIMITS.teacherMax} 个字符`),
  room: z.string().trim().max(LIMITS.roomMax, `教室不超过 ${LIMITS.roomMax} 个字符`),
  weekday: weekdaySchema,
  start: timeSchema,
  end: timeSchema,
  color: colorSchema,
  note: z.string().trim().max(LIMITS.noteMax, `备注不超过 ${LIMITS.noteMax} 个字符`),
  slotId: z.string().min(1).max(64).optional(),
  courseId: z.string().min(1).max(64).optional()
}

export const lessonInputSchema = z
  .object({ id: z.string().min(1).max(64).optional(), ...lessonFields })
  .refine(startBeforeEnd, startBeforeEndIssue)

export const lessonSchema = z
  .object({ id: z.string().min(1).max(64), ...lessonFields })
  .refine(startBeforeEnd, startBeforeEndIssue)

export const scheduleEntryInputSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  weekday: weekdaySchema,
  slotId: z.string().min(1).max(64),
  courseId: z.string().min(1).max(64)
})

const semesterStartSchema = z.iso.date('学期开始日期格式应为 YYYY-MM-DD').nullable()

export const scheduleSchema = z.object({
  semesterStart: semesterStartSchema,
  timeSlots: z.array(timeSlotSchema).max(LIMITS.timeSlotsMax).default([]),
  courses: z.array(courseSchema).max(LIMITS.coursesMax).default([]),
  lessons: z.array(lessonSchema).max(LIMITS.lessonsMax)
})

/* ------------------------------ 白板 ------------------------------ */

const whiteboardPointSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1)
})

const whiteboardStrokeSchema = z.object({
  color: colorSchema,
  width: z.number().min(1).max(48),
  points: z.array(whiteboardPointSchema).min(1).max(LIMITS.pointsPerStrokeMax)
})

const whiteboardBoardSchema = z.object({
  courseId: z.string().min(1).max(64).nullable(),
  courseName: z.string().trim().max(LIMITS.nameMax),
  strokes: z.array(whiteboardStrokeSchema).max(LIMITS.strokesMax),
  // 旧数据没有 OCR 字段，缺省为空
  ocrText: z.string().max(LIMITS.ocrTextMax).optional(),
  ocrUpdatedAt: z.string().min(1).max(40).nullable().optional(),
  ocrOverlay: z.boolean().optional(),
  updatedAt: z.string().min(1).max(40)
})

export const whiteboardSchema = z.object({
  boards: z.array(whiteboardBoardSchema).max(LIMITS.whiteboardBoardsMax),
  updatedAt: z.string().min(1).max(40)
})

/** 旧版白板：全局一份手写笔画，另带现已移除的作业文字清单 */
export const legacyWhiteboardSchema = z.object({
  homework: z.array(z.unknown()).optional(),
  strokes: z.array(whiteboardStrokeSchema).max(LIMITS.strokesMax),
  updatedAt: z.string().min(1).max(40)
})

/* ------------------------------ 设置 ------------------------------ */

const ocrEndpointSchema = z
  .string()
  .trim()
  .max(LIMITS.ocrEndpointMax, `接口地址不超过 ${LIMITS.ocrEndpointMax} 个字符`)
  .refine(
    (value) => value === '' || /^https?:\/\/\S+$/i.test(value),
    '接口地址应以 http:// 或 https:// 开头'
  )

const settingFields = {
  alwaysOnTop: z.boolean(),
  opacity: z.number().min(0.4).max(1),
  theme: z.enum(['dark', 'light']),
  widgetSize: z.enum(['compact', 'standard', 'large']),
  showTeacher: z.boolean(),
  showNextLesson: z.boolean(),
  showCountdown: z.boolean(),
  autoLaunch: z.boolean(),
  ocrEngine: z.enum(['system', 'custom']),
  ocrEndpoint: ocrEndpointSchema,
  ocrApiKey: z
    .string()
    .trim()
    .max(LIMITS.ocrApiKeyMax, `接口密钥不超过 ${LIMITS.ocrApiKeyMax} 个字符`),
  ocrLanguage: z
    .string()
    .trim()
    .max(LIMITS.ocrLanguageMax, `识别语言不超过 ${LIMITS.ocrLanguageMax} 个字符`)
}

export const settingsSchema = z.object(settingFields) satisfies z.ZodType<AppSettings>

/**
 * 设置的局部更新：未知字段直接拒绝。
 * 这里逐项写 `.optional()`（而不是对 settingsSchema 做 partial），
 * 避免未来某个字段带默认值时把未传入的字段一并重置。
 */
export const settingsPatchSchema = z
  .object({
    alwaysOnTop: z.boolean().optional(),
    opacity: z.number().min(0.4).max(1).optional(),
    theme: z.enum(['dark', 'light']).optional(),
    widgetSize: z.enum(['compact', 'standard', 'large']).optional(),
    showTeacher: z.boolean().optional(),
    showNextLesson: z.boolean().optional(),
    showCountdown: z.boolean().optional(),
    autoLaunch: z.boolean().optional(),
    ocrEngine: z.enum(['system', 'custom']).optional(),
    ocrEndpoint: ocrEndpointSchema.optional(),
    ocrApiKey: z.string().trim().max(LIMITS.ocrApiKeyMax).optional(),
    ocrLanguage: z.string().trim().max(LIMITS.ocrLanguageMax).optional()
  })
  .strict()

/* ------------------------------ OCR ------------------------------ */

/** 渲染进程渲染好的白板截图（PNG data URL），由主进程识别 */
export const ocrImageDataUrlSchema = z
  .string()
  .max(OCR_IMAGE_DATA_URL_MAX, '图片过大，请缩小后重试')
  .regex(OCR_IMAGE_DATA_URL_PATTERN, '不支持的图片格式（仅支持 PNG / JPEG / WebP / BMP）')

/** 识别一页白板：手写笔画 + 截图（印刷体兜底） */
export const ocrBoardRequestSchema = z.object({
  image: ocrImageDataUrlSchema,
  strokes: z
    .array(
      z.object({
        points: z.array(whiteboardPointSchema).min(1).max(LIMITS.pointsPerStrokeMax)
      })
    )
    .max(LIMITS.strokesMax)
})

export const semesterStartInputSchema = semesterStartSchema

/** 把 zod 错误整理成一条便于展示的中文信息 */
export function formatZodError(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map((issue) => {
      const path = issue.path.length ? `[${issue.path.join('.')}] ` : ''
      return `${path}${issue.message}`
    })
    .join('；')
}

/* ------------------------------------------------------------------ */
/* 导入导出                                                              */
/* ------------------------------------------------------------------ */

export const EXPORT_FORMAT = 'class-viewer'
/** 旧项目名导出的文件仍然允许导入 */
export const LEGACY_EXPORT_FORMAT = 'classroom-timetable'
export const EXPORT_VERSION = 1

export interface ScheduleExportFile extends ScheduleData {
  format: typeof EXPORT_FORMAT
  version: typeof EXPORT_VERSION
  exportedAt: string
}

export function buildExportFile(schedule: ScheduleData, exportedAt: Date): ScheduleExportFile {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: exportedAt.toISOString(),
    semesterStart: schedule.semesterStart,
    timeSlots: schedule.timeSlots,
    courses: schedule.courses,
    lessons: schedule.lessons
  }
}

/** 导入文件中的 id 均可省略，便于用户手写 JSON */
const importTimeSlotSchema = z
  .object({ id: z.string().min(1).max(64).optional(), ...timeSlotFields })
  .refine(startBeforeEnd, startBeforeEndIssue)

const importCourseSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  ...courseFields
})

const importLessonSchema = z
  .object({ id: z.string().min(1).max(64).optional(), ...lessonFields })
  .refine(startBeforeEnd, startBeforeEndIssue)

const importFileSchema = z.object({
  format: z
    .union(
      [z.literal(EXPORT_FORMAT), z.literal(LEGACY_EXPORT_FORMAT)],
      '不是课程表导出文件（format 字段不匹配）'
    )
    .optional(),
  version: z.literal(EXPORT_VERSION, '不支持的文件版本').optional(),
  semesterStart: semesterStartSchema.optional(),
  timeSlots: z
    .array(importTimeSlotSchema)
    .max(LIMITS.timeSlotsMax, `时间表节次不能超过 ${LIMITS.timeSlotsMax} 个`)
    .optional(),
  courses: z
    .array(importCourseSchema)
    .max(LIMITS.coursesMax, `课程数量不能超过 ${LIMITS.coursesMax}`)
    .optional(),
  lessons: z
    .array(importLessonSchema)
    .max(LIMITS.lessonsMax, `课程安排数量不能超过 ${LIMITS.lessonsMax}`)
})

export type ParseResult<T> = { ok: true; data: T } | { ok: false; error: string }

function assignIds<T extends { id?: string }>(
  items: readonly T[],
  createId: () => string
): Array<T & { id: string }> {
  const seen = new Set<string>()
  return items.map((item) => {
    let id = item.id && !seen.has(item.id) ? item.id : createId()
    while (seen.has(id)) id = createId()
    seen.add(id)
    return { ...item, id }
  })
}

/**
 * 解析并校验导入的 JSON 文本。
 * 兼容旧版只有 lessons 的文件，也支持带 timeSlots / courses 的新格式。
 * 只返回结果，不产生副作用；调用方仅在 ok 时才替换现有数据，从而保证导入失败时原数据不受影响。
 */
export function parseScheduleImport(
  text: string,
  createId: () => string
): ParseResult<ScheduleData> {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: '文件不是有效的 JSON' }
  }
  const parsed = importFileSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: formatZodError(parsed.error) }

  const timeSlots: TimeSlot[] = assignIds(parsed.data.timeSlots ?? [], createId)
  const courses: Course[] = assignIds(parsed.data.courses ?? [], createId).map((course) => ({
    ...course,
    autoExpandWhiteboard: course.autoExpandWhiteboard ?? false
  }))
  const lessons: Lesson[] = assignIds(parsed.data.lessons, createId).map((lesson) => ({
    id: lesson.id,
    name: lesson.name,
    teacher: lesson.teacher,
    room: lesson.room,
    weekday: lesson.weekday,
    start: lesson.start,
    end: lesson.end,
    color: lesson.color,
    note: lesson.note,
    ...(lesson.slotId ? { slotId: lesson.slotId } : {}),
    ...(lesson.courseId ? { courseId: lesson.courseId } : {})
  }))

  // 显式写出的节次之间不允许重叠；旧文件由课程时间推断节次，改由课程冲突检查兜底
  for (const slot of timeSlots) {
    const conflict = findTimeSlotConflict(slot, timeSlots)
    if (conflict) {
      return {
        ok: false,
        error: `时间表节次重叠：「${slot.name} ${slot.start}-${slot.end}」与「${conflict.name} ${conflict.start}-${conflict.end}」`
      }
    }
  }

  const schedule = normalizeSchedule(
    { semesterStart: parsed.data.semesterStart ?? null, timeSlots, courses, lessons },
    createId
  )

  const conflicts = findAllConflicts(schedule.lessons)
  if (conflicts.length > 0) {
    return { ok: false, error: `存在时间冲突的课程：${describeConflicts(conflicts)}` }
  }

  // 显式时间表若本身存在重叠，导入后也无法正常排课
  const slotConflict = schedule.timeSlots
    .map((slot) => findTimeSlotConflict(slot, schedule.timeSlots))
    .find((slot) => slot !== null)
  if (slotConflict) {
    return {
      ok: false,
      error: `时间表节次重叠：${slotConflict.name} ${slotConflict.start}-${slotConflict.end}`
    }
  }

  return { ok: true, data: schedule }
}
