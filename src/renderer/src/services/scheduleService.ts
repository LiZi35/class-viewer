/**
 * 课程状态计算引擎（纯函数，不依赖 Vue / Electron）。
 *
 * 时间边界约定（半开区间 [start, end)）：
 * - 当前时刻 == 开始时间 → 正在上课；
 * - 当前时刻 == 结束时间 → 本节已结束（如有连堂，下一节此刻开始）。
 *
 * 所有结果都由「课程配置 + 传入的当前时间」即时计算得出，没有任何缓存状态，
 * 因此系统时间被修改、跨天、休眠唤醒后，下一次计算自然得到正确结果。
 */
import type { Lesson, Weekday } from '@shared/types'
import { timeToMinutes } from '@shared/time'
import { atTime, getWeekday, type Dayjs } from '../utils/date'

export type LessonPhase =
  /** 课程表为空 */
  | 'empty'
  /** 今天没有课程 */
  | 'no-lesson-today'
  /** 今天还没开始上课 */
  | 'before-class'
  /** 正在上课 */
  | 'in-class'
  /** 课间休息 */
  | 'break'
  /** 今天课程已全部结束 */
  | 'finished'

/** 带具体日期时间戳的课程 */
export interface TimedLesson {
  lesson: Lesson
  startAt: number
  endAt: number
  /** 距今天的天数，0 表示今天 */
  dayOffset: number
}

export interface CurrentLessonInfo extends TimedLesson {
  remainingMs: number
  elapsedMs: number
  /** 0 ~ 1 */
  progress: number
  /** 今天第几节（从 1 开始） */
  index: number
  total: number
}

export interface UpcomingLessonInfo extends TimedLesson {
  msUntilStart: number
}

/** 当天时间轴中每节课的状态 */
export type TimelineState = 'past' | 'current' | 'next' | 'upcoming'

export interface TimelineItem extends TimedLesson {
  state: TimelineState
}

export interface ScheduleStatus {
  phase: LessonPhase
  now: number
  weekday: Weekday
  todayLessons: Lesson[]
  current: CurrentLessonInfo | null
  next: UpcomingLessonInfo | null
  firstToday: TimedLesson | null
  /** 今天全部课程（按时间排序）及各自状态，用于挂件横向展示整天课表 */
  timeline: TimelineItem[]
}

/** 向后查找下一节课的最大天数：包含 7 天后的同一星期，保证每周只有一节课时也能找到 */
const LOOKAHEAD_DAYS = 7

function compareLessons(a: Lesson, b: Lesson): number {
  return (
    timeToMinutes(a.start) - timeToMinutes(b.start) || timeToMinutes(a.end) - timeToMinutes(b.end)
  )
}

/** 某个星期的课程，按开始时间排序 */
export function getLessonsForWeekday(lessons: readonly Lesson[], weekday: Weekday): Lesson[] {
  return lessons.filter((l) => l.weekday === weekday).sort(compareLessons)
}

export function toTimedLesson(lesson: Lesson, day: Dayjs, dayOffset: number): TimedLesson {
  return {
    lesson,
    startAt: atTime(day, lesson.start).valueOf(),
    endAt: atTime(day, lesson.end).valueOf(),
    dayOffset
  }
}

/** 是否正在进行：start <= now < end */
export function isLessonActive(timed: TimedLesson, nowMs: number): boolean {
  return timed.startAt <= nowMs && nowMs < timed.endAt
}

/** 当前课程进度，范围 0 ~ 1 */
export function computeProgress(timed: TimedLesson, nowMs: number): number {
  const total = timed.endAt - timed.startAt
  if (total <= 0) return 1
  return Math.min(1, Math.max(0, (nowMs - timed.startAt) / total))
}

/** 今天正在进行的课程。若配置存在重叠，取开始最早的一节 */
export function findCurrentLesson(
  todayTimed: readonly TimedLesson[],
  nowMs: number
): TimedLesson | null {
  return todayTimed.find((t) => isLessonActive(t, nowMs)) ?? null
}

/** 从当前时刻起下一节开始的课程（开始时间严格晚于现在），可跨天查找 */
export function findNextLesson(lessons: readonly Lesson[], now: Dayjs): UpcomingLessonInfo | null {
  if (lessons.length === 0) return null
  const nowMs = now.valueOf()
  for (let offset = 0; offset <= LOOKAHEAD_DAYS; offset++) {
    const day = now.add(offset, 'day')
    const candidates = getLessonsForWeekday(lessons, getWeekday(day))
    for (const lesson of candidates) {
      const timed = toTimedLesson(lesson, day, offset)
      if (timed.startAt > nowMs) return { ...timed, msUntilStart: timed.startAt - nowMs }
    }
  }
  return null
}

/** 计算完整的课程状态 */
export function getScheduleStatus(lessons: readonly Lesson[], now: Dayjs): ScheduleStatus {
  const nowMs = now.valueOf()
  const weekday = getWeekday(now)
  const todayLessons = getLessonsForWeekday(lessons, weekday)
  const todayTimed = todayLessons.map((l) => toTimedLesson(l, now, 0))
  const next = findNextLesson(lessons, now)
  const firstToday = todayTimed[0] ?? null

  const active = findCurrentLesson(todayTimed, nowMs)
  const nextTodayId = next && next.dayOffset === 0 ? next.lesson.id : null
  const timeline: TimelineItem[] = todayTimed.map((t) => ({
    ...t,
    state:
      t === active
        ? 'current'
        : t.lesson.id === nextTodayId
          ? 'next'
          : t.endAt <= nowMs
            ? 'past'
            : 'upcoming'
  }))

  const base = { now: nowMs, weekday, todayLessons, next, firstToday, timeline, current: null }

  if (lessons.length === 0) return { ...base, phase: 'empty' }
  if (todayTimed.length === 0) return { ...base, phase: 'no-lesson-today' }

  if (active) {
    const current: CurrentLessonInfo = {
      ...active,
      remainingMs: active.endAt - nowMs,
      elapsedMs: nowMs - active.startAt,
      progress: computeProgress(active, nowMs),
      index: todayTimed.indexOf(active) + 1,
      total: todayTimed.length
    }
    return { ...base, phase: 'in-class', current }
  }

  if (nowMs < todayTimed[0].startAt) return { ...base, phase: 'before-class' }

  const lastEnd = Math.max(...todayTimed.map((t) => t.endAt))
  if (nowMs >= lastEnd) return { ...base, phase: 'finished' }

  return { ...base, phase: 'break' }
}
