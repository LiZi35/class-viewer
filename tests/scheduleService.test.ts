import { describe, expect, it } from 'vitest'
import {
  computeProgress,
  findNextLesson,
  getLessonsForWeekday,
  getScheduleStatus,
  toTimedLesson
} from '@renderer/services/scheduleService'
import { at, lesson } from './helpers'

const math = lesson(1, '08:00', '08:45', '数学')
const english = lesson(1, '08:55', '09:40', '英语')
const physics = lesson(1, '09:40', '10:25', '物理') // 与英语连堂
const chinese = lesson(3, '10:00', '10:45', '语文')
const lessons = [physics, chinese, english, math] // 故意打乱顺序

describe('getLessonsForWeekday', () => {
  it('只返回当天课程并按开始时间排序', () => {
    expect(getLessonsForWeekday(lessons, 1).map((l) => l.name)).toEqual(['数学', '英语', '物理'])
    expect(getLessonsForWeekday(lessons, 2)).toEqual([])
  })
})

describe('getScheduleStatus', () => {
  it('课程表为空', () => {
    const s = getScheduleStatus([], at('mon', '09:00'))
    expect(s.phase).toBe('empty')
    expect(s.current).toBeNull()
    expect(s.next).toBeNull()
  })

  it('当天没有课程时，给出之后最近的一节课', () => {
    const s = getScheduleStatus(lessons, at('tue', '09:00'))
    expect(s.phase).toBe('no-lesson-today')
    expect(s.next?.lesson.name).toBe('语文')
    expect(s.next?.dayOffset).toBe(1)
  })

  it('尚未开始上课：显示第一节和倒计时', () => {
    const s = getScheduleStatus(lessons, at('mon', '07:30'))
    expect(s.phase).toBe('before-class')
    expect(s.firstToday?.lesson.name).toBe('数学')
    expect(s.next?.lesson.name).toBe('数学')
    expect(s.next?.msUntilStart).toBe(30 * 60 * 1000)
  })

  it('当前时间等于开始时间，认定为正在上课', () => {
    const s = getScheduleStatus(lessons, at('mon', '08:00'))
    expect(s.phase).toBe('in-class')
    expect(s.current?.lesson.name).toBe('数学')
    expect(s.current?.progress).toBe(0)
    expect(s.current?.remainingMs).toBe(45 * 60 * 1000)
    expect(s.current?.index).toBe(1)
    expect(s.current?.total).toBe(3)
  })

  it('上课中：剩余时间、进度与下一节', () => {
    const s = getScheduleStatus(lessons, at('mon', '08:30:30'))
    expect(s.phase).toBe('in-class')
    expect(s.current?.remainingMs).toBe(14.5 * 60 * 1000)
    expect(s.current?.progress).toBeCloseTo(30.5 / 45, 5)
    expect(s.next?.lesson.name).toBe('英语')
    expect(s.next?.msUntilStart).toBe(24.5 * 60 * 1000)
  })

  it('当前时间等于结束时间，认定为课程已结束（进入课间）', () => {
    const s = getScheduleStatus(lessons, at('mon', '08:45'))
    expect(s.phase).toBe('break')
    expect(s.current).toBeNull()
    expect(s.next?.lesson.name).toBe('英语')
    expect(s.next?.msUntilStart).toBe(10 * 60 * 1000)
  })

  it('连堂课程在边界时刻直接切换到下一节', () => {
    const before = getScheduleStatus(lessons, at('mon', '09:39:59'))
    expect(before.current?.lesson.name).toBe('英语')
    expect(before.next?.lesson.name).toBe('物理')
    expect(before.next?.msUntilStart).toBe(1000)

    const after = getScheduleStatus(lessons, at('mon', '09:40'))
    expect(after.phase).toBe('in-class')
    expect(after.current?.lesson.name).toBe('物理')
    expect(after.current?.index).toBe(3)
  })

  it('最后一节课进行中时，下一节跨天查找', () => {
    const s = getScheduleStatus(lessons, at('mon', '10:00'))
    expect(s.current?.lesson.name).toBe('物理')
    expect(s.next?.lesson.name).toBe('语文')
    expect(s.next?.dayOffset).toBe(2)
  })

  it('今日课程结束后给出之后的第一节课', () => {
    const s = getScheduleStatus(lessons, at('mon', '10:25'))
    expect(s.phase).toBe('finished')
    expect(s.next?.lesson.name).toBe('语文')
    expect(s.next?.startAt).toBe(at('wed', '10:00').valueOf())
  })

  it('跨天：周日深夜之后能找到下周一第一节', () => {
    const s = getScheduleStatus(lessons, at('sun', '23:59:59'))
    expect(s.phase).toBe('no-lesson-today')
    expect(s.next?.lesson.name).toBe('数学')
    expect(s.next?.msUntilStart).toBe(8 * 3600 * 1000 + 1000)
  })

  it('每周只有一节课且已上完时，找到下周同一天', () => {
    const only = [lesson(3, '10:00', '10:45', '语文')]
    const s = getScheduleStatus(only, at('wed', '11:00'))
    expect(s.phase).toBe('finished')
    expect(s.next?.dayOffset).toBe(7)
  })

  it('同一个时刻不同日期得到不同状态（日期变化自动更新）', () => {
    expect(getScheduleStatus(lessons, at('mon', '10:10')).phase).toBe('in-class')
    expect(getScheduleStatus(lessons, at('tue', '10:10')).phase).toBe('no-lesson-today')
    expect(getScheduleStatus(lessons, at('wed', '10:10')).phase).toBe('in-class')
  })

  it('配置存在重叠时仍能给出确定的当前课程', () => {
    const overlapped = [lesson(1, '08:00', '09:00', 'A'), lesson(1, '08:30', '09:30', 'B')]
    const s = getScheduleStatus(overlapped, at('mon', '08:40'))
    expect(s.current?.lesson.name).toBe('A')
    expect(getScheduleStatus(overlapped, at('mon', '09:10')).current?.lesson.name).toBe('B')
    expect(getScheduleStatus(overlapped, at('mon', '09:30')).phase).toBe('finished')
  })
})

describe('timeline', () => {
  const states = (time: string): string[] =>
    getScheduleStatus(lessons, at('mon', time)).timeline.map((t) => `${t.lesson.name}:${t.state}`)

  it('上课前：第一节为下一节，其余为未开始', () => {
    expect(states('07:00')).toEqual(['数学:next', '英语:upcoming', '物理:upcoming'])
  })
  it('上课中：已结束、当前、下一节依次标记', () => {
    expect(states('09:00')).toEqual(['数学:past', '英语:current', '物理:next'])
  })
  it('课间：下一节高亮', () => {
    expect(states('08:50')).toEqual(['数学:past', '英语:next', '物理:upcoming'])
  })
  it('放学后全部为已结束；无课时为空', () => {
    expect(states('11:00')).toEqual(['数学:past', '英语:past', '物理:past'])
    expect(getScheduleStatus(lessons, at('tue', '09:00')).timeline).toEqual([])
  })
})

describe('findNextLesson / computeProgress', () => {
  it('开始时间严格晚于当前时间才算下一节', () => {
    expect(findNextLesson(lessons, at('mon', '08:00'))?.lesson.name).toBe('英语')
  })

  it('进度限制在 0 ~ 1', () => {
    const t = toTimedLesson(math, at('mon', '00:00'), 0)
    expect(computeProgress(t, at('mon', '07:00').valueOf())).toBe(0)
    expect(computeProgress(t, at('mon', '08:22:30').valueOf())).toBeCloseTo(0.5, 5)
    expect(computeProgress(t, at('mon', '09:00').valueOf())).toBe(1)
  })
})
