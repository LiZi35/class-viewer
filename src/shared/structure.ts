/**
 * 时间表 / 课程定义 / 课程表之间的数据整理与关联。
 * 纯函数，主进程、渲染进程与测试共用。
 *
 * 旧版本只有 lessons（每条都带完整时间与课程字段）。为了保证老数据平滑升级，
 * normalizeSchedule 会补齐 timeSlots、courses，并把 lesson 关联到对应节次和课程。
 */
import type { Course, Lesson, ScheduleData, TimeSlot, Weekday } from './types'
import { createDefaultTimeSlots } from './defaults'
import { timeToMinutes } from './time'

function uniqueId(seen: Set<string>, id: string | undefined, createId: () => string): string {
  if (id && !seen.has(id)) {
    seen.add(id)
    return id
  }
  let next = createId()
  while (seen.has(next)) next = createId()
  seen.add(next)
  return next
}

function sameCourse(a: Pick<Course, 'name' | 'teacher' | 'room' | 'color'>, b: Course): boolean {
  return (
    a.name === b.name &&
    a.teacher === b.teacher &&
    a.room === b.room &&
    a.color.toLowerCase() === b.color.toLowerCase()
  )
}

export function buildLesson(
  slot: Pick<TimeSlot, 'id' | 'start' | 'end'>,
  course: Pick<Course, 'id' | 'name' | 'teacher' | 'room' | 'color' | 'note'>,
  weekday: Weekday,
  id: string
): Lesson {
  return {
    id,
    name: course.name,
    teacher: course.teacher,
    room: course.room,
    weekday,
    start: slot.start,
    end: slot.end,
    color: course.color,
    note: course.note,
    slotId: slot.id,
    courseId: course.id
  }
}

export function sortSchedule(schedule: ScheduleData): ScheduleData {
  return {
    ...schedule,
    timeSlots: [...schedule.timeSlots].sort(
      (a, b) =>
        timeToMinutes(a.start) - timeToMinutes(b.start) ||
        timeToMinutes(a.end) - timeToMinutes(b.end)
    ),
    lessons: [...schedule.lessons].sort(
      (a, b) => a.weekday - b.weekday || timeToMinutes(a.start) - timeToMinutes(b.start)
    )
  }
}

/**
 * 补齐结构并同步关联字段。可以重复调用（幂等）。
 * 规则：
 * - 没有时间表时，优先从旧课程的起止时间推断；完全没有课程时使用常用作息。
 * - 没有课程定义时，从旧课程的同名同教师记录推断。
 * - 每条课程都尽量关联到节次和课程定义；找不到时自动创建。
 * - 关联后，课程的时间、名称、教师等以时间表和课程定义为准。
 */
export function normalizeSchedule(input: ScheduleData, createId: () => string): ScheduleData {
  const rawSlots = Array.isArray(input.timeSlots) ? input.timeSlots : []
  const rawCourses = Array.isArray(input.courses) ? input.courses : []
  const rawLessons = Array.isArray(input.lessons) ? input.lessons : []

  const slotIds = new Set<string>()
  const slots: TimeSlot[] = rawSlots.map((slot) => ({
    ...slot,
    id: uniqueId(slotIds, slot.id, createId)
  }))
  const courseIds = new Set<string>()
  const courses: Course[] = rawCourses.map((course) => ({
    ...course,
    id: uniqueId(courseIds, course.id, createId)
  }))
  const slotById = new Map(slots.map((slot) => [slot.id, slot]))
  const courseById = new Map(courses.map((course) => [course.id, course]))

  // 旧数据升级：时间表为空时，从课程时间去重推断节次
  if (slots.length === 0 && rawLessons.length > 0) {
    const seenRanges = new Set<string>()
    const ranges = [...rawLessons]
      .map((lesson) => ({ start: lesson.start, end: lesson.end }))
      .filter(({ start, end }) => {
        const key = `${start}-${end}`
        if (seenRanges.has(key)) return false
        seenRanges.add(key)
        return true
      })
      .sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start))
    ranges.forEach((range, index) => {
      const slot: TimeSlot = {
        id: createId(),
        name: `第 ${index + 1} 节`,
        start: range.start,
        end: range.end
      }
      slots.push(slot)
      slotById.set(slot.id, slot)
    })
  }
  if (slots.length === 0) {
    for (const slot of createDefaultTimeSlots(createId)) {
      slots.push(slot)
      slotById.set(slot.id, slot)
    }
  }

  // 旧数据升级：课程定义为空时，从旧课程字段推断
  if (courses.length === 0) {
    for (const lesson of rawLessons) {
      if (courses.some((course) => sameCourse(lesson, course))) continue
      const course: Course = {
        id: createId(),
        name: lesson.name,
        teacher: lesson.teacher,
        room: lesson.room,
        color: lesson.color,
        note: lesson.note,
        autoExpandWhiteboard: false
      }
      courses.push(course)
      courseById.set(course.id, course)
    }
  }

  const lessonIds = new Set<string>()
  const lessons: Lesson[] = rawLessons.map((lesson) => {
    let slot = lesson.slotId ? slotById.get(lesson.slotId) : undefined
    if (!slot) {
      slot = slots.find((item) => item.start === lesson.start && item.end === lesson.end)
    }
    if (!slot) {
      slot = {
        id: createId(),
        name: `第 ${slots.length + 1} 节`,
        start: lesson.start,
        end: lesson.end
      }
      slots.push(slot)
      slotById.set(slot.id, slot)
    }

    let course = lesson.courseId ? courseById.get(lesson.courseId) : undefined
    if (!course) course = courses.find((item) => sameCourse(lesson, item))
    if (!course) {
      course = {
        id: createId(),
        name: lesson.name,
        teacher: lesson.teacher,
        room: lesson.room,
        color: lesson.color,
        note: lesson.note,
        autoExpandWhiteboard: false
      }
      courses.push(course)
      courseById.set(course.id, course)
    }

    return buildLesson(slot, course, lesson.weekday, uniqueId(lessonIds, lesson.id, createId))
  })

  return sortSchedule({ ...input, timeSlots: slots, courses, lessons })
}

/** 节次时间是否与现有节次重叠（相邻不算） */
export function findTimeSlotConflict(
  candidate: { id?: string; start: string; end: string },
  slots: readonly TimeSlot[]
): TimeSlot | null {
  return (
    slots.find(
      (slot) =>
        slot.id !== candidate.id &&
        timeToMinutes(candidate.start) < timeToMinutes(slot.end) &&
        timeToMinutes(slot.start) < timeToMinutes(candidate.end)
    ) ?? null
  )
}

/* ------------------------------ 白板自动展示 ------------------------------ */

export function getWeekdayOfDate(date: Date): Weekday {
  const day = date.getDay()
  return (day === 0 ? 7 : day) as Weekday
}

export function localDateKey(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** 当前正在进行的课程；若有重叠，取开始最早的一节（与挂件引擎约定一致） */
export function findCurrentLessonForDate(lessons: readonly Lesson[], date: Date): Lesson | null {
  const weekday = getWeekdayOfDate(date)
  const current =
    date.getHours() * 60 +
    date.getMinutes() +
    date.getSeconds() / 60 +
    date.getMilliseconds() / 60000
  let found: Lesson | null = null
  for (const lesson of lessons) {
    if (lesson.weekday !== weekday) continue
    if (timeToMinutes(lesson.start) <= current && current < timeToMinutes(lesson.end)) {
      if (
        !found ||
        timeToMinutes(lesson.start) < timeToMinutes(found.start) ||
        (lesson.start === found.start && timeToMinutes(lesson.end) < timeToMinutes(found.end))
      ) {
        found = lesson
      }
    }
  }
  return found
}

export interface HomeworkAutoContext {
  courses: readonly Course[]
  /** 节次也称为自习（例如“晚自习”），用于判断是否自习课 */
  timeSlots?: readonly TimeSlot[]
}

/** 课程安排对应的课程定义；旧数据没有 courseId 时按名称匹配 */
export function findCourseForLesson(lesson: Lesson, courses: readonly Course[]): Course | null {
  return (
    (lesson.courseId && courses.find((item) => item.id === lesson.courseId)) ||
    courses.find((item) => item.name === lesson.name) ||
    null
  )
}

const SELF_STUDY_PATTERN = /自习/

/** 是否自习课：课程名称、课程安排名称或节次名称里含“自习” */
export function isSelfStudyLesson(lesson: Lesson, context: HomeworkAutoContext): boolean {
  const course = findCourseForLesson(lesson, context.courses)
  const slot = lesson.slotId
    ? context.timeSlots?.find((item) => item.id === lesson.slotId)
    : context.timeSlots?.find((item) => item.start === lesson.start && item.end === lesson.end)
  return (
    SELF_STUDY_PATTERN.test(course?.name ?? lesson.name) ||
    SELF_STUDY_PATTERN.test(lesson.name) ||
    SELF_STUDY_PATTERN.test(slot?.name ?? '')
  )
}

/**
 * 是否需要在该课程开始时自动展示作业白板抽屉：
 * 课程编辑中勾选了“自动展开白板”，或这是一节自习课。
 */
export function shouldAutoShowHomework(lesson: Lesson, context: HomeworkAutoContext): boolean {
  return (
    Boolean(findCourseForLesson(lesson, context.courses)?.autoExpandWhiteboard) ||
    isSelfStudyLesson(lesson, context)
  )
}
