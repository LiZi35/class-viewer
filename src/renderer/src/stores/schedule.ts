/**
 * 课程数据状态。权威数据在主进程，本 store 是同步过来的只读副本；
 * 修改操作通过 IPC 交给主进程校验与保存，保存成功后主进程广播新状态，再由 hydrate 写回。
 */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type {
  Course,
  CourseInput,
  Lesson,
  LessonInput,
  ScheduleData,
  ScheduleEntryInput,
  TimeSlot,
  TimeSlotInput,
  Weekday
} from '@shared/types'
import { WEEKDAYS } from '@shared/types'
import { findAllConflicts } from '@shared/conflicts'
import type { ElectronApi } from '@shared/ipc'
import { getApi, plain, unwrap } from '@renderer/api'
import { getLessonsForWeekday } from '@renderer/services/scheduleService'

export const useScheduleStore = defineStore('schedule', () => {
  const lessons = ref<Lesson[]>([])
  const timeSlots = ref<TimeSlot[]>([])
  const courses = ref<Course[]>([])
  const semesterStart = ref<string | null>(null)

  const conflicts = computed(() => findAllConflicts(lessons.value))
  const conflictIds = computed(() => {
    const ids = new Set<string>()
    for (const { a, b } of conflicts.value) {
      ids.add(a.id)
      ids.add(b.id)
    }
    return ids
  })

  const lessonsByWeekday = computed(() => {
    const map = {} as Record<Weekday, Lesson[]>
    for (const day of WEEKDAYS) map[day] = getLessonsForWeekday(lessons.value, day)
    return map
  })

  const slotById = computed(() => new Map(timeSlots.value.map((slot) => [slot.id, slot])))
  const courseById = computed(() => new Map(courses.value.map((course) => [course.id, course])))

  /** 课程表格子：`星期-节次` → 课程安排 */
  const lessonByCell = computed(() => {
    const map = new Map<string, Lesson>()
    for (const lesson of lessons.value) {
      if (lesson.slotId) map.set(`${lesson.weekday}-${lesson.slotId}`, lesson)
    }
    return map
  })

  const usedSlotCounts = computed(() => {
    const map = new Map<string, number>()
    for (const lesson of lessons.value) {
      if (!lesson.slotId) continue
      map.set(lesson.slotId, (map.get(lesson.slotId) ?? 0) + 1)
    }
    return map
  })

  const usedCourseCounts = computed(() => {
    const map = new Map<string, number>()
    for (const lesson of lessons.value) {
      if (!lesson.courseId) continue
      map.set(lesson.courseId, (map.get(lesson.courseId) ?? 0) + 1)
    }
    return map
  })

  function hydrate(data: ScheduleData): void {
    lessons.value = data.lessons
    timeSlots.value = data.timeSlots
    courses.value = data.courses
    semesterStart.value = data.semesterStart
  }

  function entryFor(weekday: Weekday, slotId: string): Lesson | undefined {
    return lessonByCell.value.get(`${weekday}-${slotId}`)
  }

  const api = (): ElectronApi => getApi()

  return {
    lessons,
    timeSlots,
    courses,
    semesterStart,
    conflicts,
    conflictIds,
    lessonsByWeekday,
    slotById,
    courseById,
    lessonByCell,
    usedSlotCounts,
    usedCourseCounts,
    hydrate,
    entryFor,
    saveLesson: (input: LessonInput) => unwrap(api().saveLesson(plain(input))),
    deleteLesson: (id: string) => unwrap(api().deleteLesson(id)),
    saveTimeSlot: (input: TimeSlotInput) => unwrap(api().saveTimeSlot(plain(input))),
    deleteTimeSlot: (id: string) => unwrap(api().deleteTimeSlot(id)),
    saveCourse: (input: CourseInput) => unwrap(api().saveCourse(plain(input))),
    deleteCourse: (id: string) => unwrap(api().deleteCourse(id)),
    saveScheduleEntry: (input: ScheduleEntryInput) => unwrap(api().saveScheduleEntry(plain(input))),
    deleteScheduleEntry: (id: string) => unwrap(api().deleteScheduleEntry(id)),
    setSemesterStart: (date: string | null) => unwrap(api().setSemesterStart(date)),
    importSchedule: () => unwrap(api().importSchedule()),
    exportSchedule: () => unwrap(api().exportSchedule()),
    loadSample: () => unwrap(api().loadSampleSchedule()),
    clearAll: () => unwrap(api().clearSchedule())
  }
})
