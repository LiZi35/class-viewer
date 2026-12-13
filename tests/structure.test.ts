import { describe, expect, it } from 'vitest'
import type { Course, Lesson, ScheduleData, TimeSlot } from '@shared/types'
import {
  findCurrentLessonForDate,
  findTimeSlotConflict,
  isSelfStudyLesson,
  localDateKey,
  normalizeSchedule,
  shouldAutoShowHomework
} from '@shared/structure'
import { lesson } from './helpers'

let seq = 0
const createId = (): string => `generated-${++seq}`

const slot: TimeSlot = {
  id: 'slot-1',
  name: '第 1 节',
  start: '08:00',
  end: '08:45'
}

const course: Course = {
  id: 'course-1',
  name: '数学',
  teacher: '李老师',
  room: '301',
  color: '#4F8EF7',
  note: '',
  autoExpandWhiteboard: false
}

describe('normalizeSchedule', () => {
  it('旧版只有 lessons 的数据会补齐时间表、课程定义并建立关联', () => {
    const old: ScheduleData = {
      semesterStart: null,
      timeSlots: [],
      courses: [],
      lessons: [
        lesson(1, '08:00', '08:45', '数学', { teacher: '李老师', color: '#4F8EF7' }),
        lesson(2, '08:00', '08:45', '数学', { teacher: '李老师', color: '#4F8EF7' }),
        lesson(1, '08:55', '09:40', '自习', { color: '#7A8B99' })
      ]
    }
    const next = normalizeSchedule(old, createId)
    expect(next.timeSlots.map((item) => `${item.start}-${item.end}`)).toEqual([
      '08:00-08:45',
      '08:55-09:40'
    ])
    expect(next.courses.map((item) => item.name).sort()).toEqual(['数学', '自习'])
    expect(next.lessons.every((item) => item.slotId && item.courseId)).toBe(true)
    expect(next.lessons[0].start).toBe('08:00')
    const mathLessons = next.lessons.filter((item) => item.name === '数学')
    expect(mathLessons).toHaveLength(2)
    expect(mathLessons[1].courseId).toBe(mathLessons[0].courseId)
  })

  it('修改节次时间后再整理，关联课程的时间会跟随节次', () => {
    const base = normalizeSchedule(
      {
        semesterStart: null,
        timeSlots: [slot],
        courses: [course],
        lessons: [lesson(1, '08:00', '08:45', '数学', { slotId: slot.id, courseId: course.id })]
      },
      createId
    )
    const changed = normalizeSchedule(
      { ...base, timeSlots: [{ ...slot, start: '08:10', end: '08:55' }] },
      createId
    )
    expect(changed.lessons[0]).toMatchObject({ start: '08:10', end: '08:55' })
  })
})

describe('time slots', () => {
  it('检测重叠，但相邻节次不算冲突', () => {
    expect(findTimeSlotConflict({ start: '08:30', end: '09:00', id: 'other' }, [slot])?.id).toBe(
      'slot-1'
    )
    expect(findTimeSlotConflict({ start: '08:45', end: '09:30', id: 'next' }, [slot])).toBeNull()
    expect(findTimeSlotConflict({ start: '08:10', end: '08:40', id: slot.id }, [slot])).toBeNull()
  })
})

describe('作业白板自动展示', () => {
  const build = (changes: Partial<Course>): Lesson => {
    const nextCourse = { ...course, ...changes }
    return lesson(1, '08:00', '08:45', nextCourse.name, {
      courseId: nextCourse.id,
      slotId: slot.id
    })
  }

  it('只有勾选自动展开的课程才会自动展示', () => {
    expect(
      shouldAutoShowHomework(build({ autoExpandWhiteboard: true }), {
        courses: [{ ...course, autoExpandWhiteboard: true }]
      })
    ).toBe(true)
    expect(
      shouldAutoShowHomework(build({ autoExpandWhiteboard: false }), {
        courses: [course]
      })
    ).toBe(false)
  })

  it('课程没有关联或不存在时不会自动展示', () => {
    expect(
      shouldAutoShowHomework(lesson(1, '08:00', '08:45', '未知课程'), {
        courses: [course]
      })
    ).toBe(false)
  })

  it('自习课即使没有勾选也会自动展示：课程名、课程安排或节次名含“自习”', () => {
    const selfStudy: Course = { ...course, id: 'course-2', name: '自习' }
    const byCourse = lesson(1, '08:00', '08:45', '自习', {
      courseId: selfStudy.id,
      slotId: slot.id
    })
    expect(isSelfStudyLesson(byCourse, { courses: [selfStudy] })).toBe(true)
    expect(shouldAutoShowHomework(byCourse, { courses: [selfStudy] })).toBe(true)

    // 旧数据没有 courseId，只能按名称判断
    const legacy = lesson(1, '08:00', '08:45', '自习')
    expect(shouldAutoShowHomework(legacy, { courses: [course] })).toBe(true)

    // 节次名叫“晚自习”也算
    const eveningSlot: TimeSlot = { id: 'slot-2', name: '晚自习', start: '19:00', end: '20:00' }
    const evening = lesson(1, '19:00', '20:00', '数学', {
      courseId: course.id,
      slotId: eveningSlot.id
    })
    expect(isSelfStudyLesson(evening, { courses: [course], timeSlots: [eveningSlot] })).toBe(true)
    expect(shouldAutoShowHomework(evening, { courses: [course], timeSlots: [eveningSlot] })).toBe(
      true
    )
  })

  it('按本地日期和星期找到正在进行的课程', () => {
    const math = lesson(1, '08:00', '08:45', '数学')
    const now = new Date(2026, 10, 23, 8, 30) // 2026-11-23 周一
    expect(findCurrentLessonForDate([math], now)?.name).toBe('数学')
    expect(findCurrentLessonForDate([math], new Date(2026, 10, 23, 9, 0))).toBeNull()
    expect(localDateKey(now)).toBe('2026-11-23')
  })
})
