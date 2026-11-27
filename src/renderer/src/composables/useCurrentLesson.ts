import { computed, type ComputedRef, type Ref } from 'vue'
import { useScheduleStore } from '@renderer/stores/schedule'
import { getScheduleStatus, type ScheduleStatus } from '@renderer/services/scheduleService'
import { dayjs, getTeachingWeek } from '@renderer/utils/date'
import { useClock } from './useClock'

/**
 * 当前课程状态：课程数据或时间任一变化都会重新计算。
 * 跨天无需特殊处理——日期取自实时时间，过了零点自然得到新一天的课程。
 */
export function useCurrentLesson(): {
  now: Readonly<Ref<number>>
  status: ComputedRef<ScheduleStatus>
  teachingWeek: ComputedRef<number | null>
} {
  const now = useClock()
  const schedule = useScheduleStore()
  const status = computed(() => getScheduleStatus(schedule.lessons, dayjs(now.value)))
  const teachingWeek = computed(() => getTeachingWeek(schedule.semesterStart, dayjs(now.value)))
  return { now, status, teachingWeek }
}
