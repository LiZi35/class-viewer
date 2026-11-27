/**
 * 数据校验：课程、设置、导入文件。
 * 主进程以此作为 IPC 入参的权威校验；渲染进程表单复用其中的冲突检测，保证规则一致。
 */
import { z } from 'zod'
import type { AppSettings, Lesson, ScheduleData } from './types'
import { describeConflicts, findAllConflicts } from './conflicts'
import { TIME_PATTERN, timeToMinutes } from './time'

// 冲突检测函数不依赖 zod，单独放在 conflicts.ts，这里重新导出方便主进程使用
export { describeConflicts, findAllConflicts, findConflictsFor, isOverlapping } from './conflicts'

export const LIMITS = {
  nameMax: 40,
  teacherMax: 20,
  roomMax: 30,
  noteMax: 200,
  lessonsMax: 500,
  importFileBytes: 2 * 1024 * 1024
} as const

const timeSchema = z.string().regex(TIME_PATTERN, '时间格式应为 HH:mm')
const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, '颜色格式应为 #RRGGBB')
const weekdaySchema = z.literal([1, 2, 3, 4, 5, 6, 7], '星期取值应为 1~7')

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
  note: z.string().trim().max(LIMITS.noteMax, `备注不超过 ${LIMITS.noteMax} 个字符`)
}

const startBeforeEnd = (l: { start: string; end: string }): boolean =>
  timeToMinutes(l.start) < timeToMinutes(l.end)
const startBeforeEndIssue = { message: '开始时间必须早于结束时间', path: ['end'] }

export const lessonInputSchema = z
  .object({ id: z.string().min(1).max(64).optional(), ...lessonFields })
  .refine(startBeforeEnd, startBeforeEndIssue)

export const lessonSchema = z
  .object({ id: z.string().min(1).max(64), ...lessonFields })
  .refine(startBeforeEnd, startBeforeEndIssue)

const semesterStartSchema = z.iso.date('学期开始日期格式应为 YYYY-MM-DD').nullable()

export const scheduleSchema = z.object({
  semesterStart: semesterStartSchema,
  lessons: z.array(lessonSchema).max(LIMITS.lessonsMax)
})

export const settingsSchema = z.object({
  alwaysOnTop: z.boolean(),
  opacity: z.number().min(0.4).max(1),
  theme: z.enum(['dark', 'light']),
  widgetSize: z.enum(['compact', 'standard', 'large']),
  showTeacher: z.boolean(),
  showNextLesson: z.boolean(),
  showCountdown: z.boolean(),
  autoLaunch: z.boolean()
}) satisfies z.ZodType<AppSettings>

/** 设置的局部更新：未知字段直接拒绝 */
export const settingsPatchSchema = settingsSchema.partial().strict()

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

export const EXPORT_FORMAT = 'classroom-timetable'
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
    lessons: schedule.lessons
  }
}

/** 导入文件中的课程 id 可省略，便于用户手写 JSON */
const importLessonSchema = z
  .object({ id: z.string().min(1).max(64).optional(), ...lessonFields })
  .refine(startBeforeEnd, startBeforeEndIssue)

const importFileSchema = z.object({
  format: z.literal(EXPORT_FORMAT, '不是课程表导出文件（format 字段不匹配）').optional(),
  version: z.literal(EXPORT_VERSION, '不支持的文件版本').optional(),
  semesterStart: semesterStartSchema.optional(),
  lessons: z
    .array(importLessonSchema)
    .max(LIMITS.lessonsMax, `课程数量不能超过 ${LIMITS.lessonsMax}`)
})

export type ParseResult<T> = { ok: true; data: T } | { ok: false; error: string }

/**
 * 解析并校验导入的 JSON 文本。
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

  // 补齐缺失或重复的 id
  const seen = new Set<string>()
  const lessons: Lesson[] = parsed.data.lessons.map((l) => {
    const id = l.id && !seen.has(l.id) ? l.id : createId()
    seen.add(id)
    return { ...l, id }
  })

  const conflicts = findAllConflicts(lessons)
  if (conflicts.length > 0) {
    return { ok: false, error: `存在时间冲突的课程：${describeConflicts(conflicts)}` }
  }

  return { ok: true, data: { semesterStart: parsed.data.semesterStart ?? null, lessons } }
}
