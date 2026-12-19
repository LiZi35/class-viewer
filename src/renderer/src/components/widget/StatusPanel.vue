<script setup lang="ts">
/**
 * 挂件右侧状态：本节剩余 / 距上课倒计时，以及下一节课提示。
 */
import { computed } from 'vue'
import type { AppSettings } from '@shared/types'
import type { ScheduleStatus } from '@renderer/services/scheduleService'
import { useCountdown } from '@renderer/composables/useCountdown'
import { dayjs, relativeDayLabel } from '@renderer/utils/date'

const props = defineProps<{ status: ScheduleStatus; settings: AppSettings }>()

const withTeacher = (name: string, teacher: string): string =>
  props.settings.showTeacher && teacher ? `${name} ${teacher}` : name

/** 倒计时目标：上课中为下课时间，课前 / 课间为下一节开始时间 */
const target = computed(() => {
  const s = props.status
  if (s.phase === 'in-class') return s.current?.endAt ?? null
  if (s.phase === 'break' || s.phase === 'before-class') return s.next?.startAt ?? null
  return null
})
const { text: countdown } = useCountdown(target)
const { text: nextCountdown } = useCountdown(() => props.status.next?.startAt ?? null)

const view = computed(() => {
  const { phase, next, now } = props.status
  const nextDay = next ? relativeDayLabel(dayjs(next.startAt), dayjs(now)) : ''

  switch (phase) {
    case 'in-class': {
      let sub = ''
      if (props.settings.showNextLesson && next) {
        // 今天的下一节显示倒计时；在之后某天的，显示日期与时间（几天的倒计时没有意义且太长）
        sub =
          next.dayOffset === 0 && props.settings.showCountdown
            ? `下一节 ${next.lesson.name} ${nextCountdown.value} 后`
            : `下一节 ${next.dayOffset === 0 ? '' : `${nextDay} `}${next.lesson.start} ${next.lesson.name}`
      }
      return { label: '本节剩余', main: '', sub }
    }
    case 'break':
      return {
        label: '课间休息，距上课',
        main: '',
        sub: next ? `下一节 ${withTeacher(next.lesson.name, next.lesson.teacher)}` : ''
      }
    case 'before-class':
      return {
        label: '距第一节上课',
        main: '',
        sub: next ? withTeacher(next.lesson.name, next.lesson.teacher) : ''
      }
    case 'finished':
      return {
        label: '今日课程已结束',
        main: next ? `${nextDay} ${next.lesson.start}` : '',
        sub: next ? `第一节 ${next.lesson.name}` : '近期没有课程'
      }
    case 'no-lesson-today':
      return {
        label: '下一节',
        main: next ? `${nextDay} ${next.lesson.start}` : '',
        sub: next ? next.lesson.name : '近期没有课程'
      }
    default:
      return null
  }
})

const showCountdown = computed(() => props.settings.showCountdown && target.value !== null)
</script>

<template>
  <div v-if="view" class="status">
    <span class="status-label">{{ view.label }}</span>
    <span v-if="showCountdown" class="status-main digits">{{ countdown }}</span>
    <span v-else-if="view.main" class="status-main is-text digits">{{ view.main }}</span>
    <span v-if="view.sub" class="status-sub">{{ view.sub }}</span>
  </div>
</template>

<style scoped>
.status {
  display: flex;
  flex-direction: column;
  justify-content: center;
  width: 11.5em;
  flex: none;
  min-width: 0;
  padding-left: 0.9em;
  border-left: 1px solid var(--hairline);
  color: var(--ink);
}
.status-label,
.status-sub {
  font-size: 0.8em;
  line-height: 1.15;
  color: var(--ink-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.status-main {
  margin: 0.02em 0;
  font-size: 1.75em;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
}
.status-main.is-text {
  font-size: 1.25em;
}
</style>
