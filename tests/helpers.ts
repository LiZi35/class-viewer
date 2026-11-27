import type { Lesson, Weekday } from '@shared/types'
import { dayjs, type Dayjs } from '@renderer/utils/date'

let seq = 0

export function lesson(
  weekday: Weekday,
  start: string,
  end: string,
  name = `课程${++seq}`,
  extra: Partial<Lesson> = {}
): Lesson {
  return {
    id: extra.id ?? `id-${name}-${weekday}-${start}`,
    name,
    teacher: '张老师',
    room: '101',
    weekday,
    start,
    end,
    color: '#4F8EF7',
    note: '',
    ...extra
  }
}

/** 2026-11-23 是周一。at('mon', '08:00') 返回该周对应星期的时刻 */
const MONDAY = '2026-11-23'
const OFFSET = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 } as const

export function at(day: keyof typeof OFFSET, time: string): Dayjs {
  return dayjs(`${MONDAY}T${time.length === 5 ? `${time}:00` : time}`).add(OFFSET[day], 'day')
}
