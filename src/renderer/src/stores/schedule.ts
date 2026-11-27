/**
 * 课程数据状态。权威数据在主进程，本 store 是同步过来的只读副本；
 * 修改操作通过 IPC 交给主进程校验与保存，保存成功后主进程广播新状态，再由 hydrate 写回。
 */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { Lesson, LessonInput, ScheduleData, Weekday } from '@shared/types'
import { WEEKDAYS } from '@shared/types'
import { findAllConflicts } from '@shared/conflicts'
import type { ElectronApi } from '@shared/ipc'
import { getApi, plain, unwrap } from '@renderer/api'
import { getLessonsForWeekday } from '@renderer/services/scheduleService'

export const useScheduleStore = defineStore('schedule', () => {
  const lessons = ref<Lesson[]>([])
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

  function hydrate(data: ScheduleData): void {
    lessons.value = data.lessons
    semesterStart.value = data.semesterStart
  }

  const api = (): ElectronApi => getApi()

  return {
    lessons,
    semesterStart,
    conflicts,
    conflictIds,
    lessonsByWeekday,
    hydrate,
    saveLesson: (input: LessonInput) => unwrap(api().saveLesson(plain(input))),
    deleteLesson: (id: string) => unwrap(api().deleteLesson(id)),
    setSemesterStart: (date: string | null) => unwrap(api().setSemesterStart(date)),
    importSchedule: () => unwrap(api().importSchedule()),
    exportSchedule: () => unwrap(api().exportSchedule()),
    loadSample: () => unwrap(api().loadSampleSchedule()),
    clearAll: () => unwrap(api().clearSchedule())
  }
})
