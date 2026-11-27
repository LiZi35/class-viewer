<script setup lang="ts">
/**
 * 周课表：按星期分列、按时间排序；高亮今天所在列与正在进行的课程。
 */
import { computed } from 'vue'
import { Plus } from '@element-plus/icons-vue'
import { WEEKDAYS, WEEKDAY_LABELS, type Weekday } from '@shared/types'
import { useScheduleStore } from '@renderer/stores/schedule'
import { useCurrentLesson } from '@renderer/composables/useCurrentLesson'
import { useLessonEditor } from '@renderer/composables/useLessonEditor'
import { dayjs } from '@renderer/utils/date'
import LessonCard from '@renderer/components/schedule/LessonCard.vue'

const store = useScheduleStore()
const { now, status } = useCurrentLesson()
const editor = useLessonEditor()

const columns = computed(() => {
  const monday = dayjs(now.value).startOf('isoWeek')
  return WEEKDAYS.map((day) => ({
    day,
    label: WEEKDAY_LABELS[day],
    date: monday.add(day - 1, 'day').format('M/D'),
    isToday: day === status.value.weekday,
    lessons: store.lessonsByWeekday[day]
  }))
})

function progressOf(id: string): number | null {
  const current = status.value.current
  return current && current.lesson.id === id ? current.progress : null
}

function add(day: Weekday): void {
  editor.openCreate(day)
}
</script>

<template>
  <el-scrollbar class="week-scroll">
    <div class="week">
      <section
        v-for="col in columns"
        :key="col.day"
        class="day"
        :class="{ 'is-today': col.isToday }"
      >
        <header class="day-head">
          <span class="day-name">{{ col.label }}</span>
          <span class="day-date digits">{{ col.date }}</span>
          <el-tag v-if="col.isToday" size="small" effect="dark" round>今天</el-tag>
          <span class="day-count">{{ col.lessons.length ? `${col.lessons.length} 节` : '' }}</span>
        </header>
        <div class="day-body">
          <LessonCard
            v-for="lesson in col.lessons"
            :key="lesson.id"
            :lesson="lesson"
            :progress="progressOf(lesson.id)"
            :conflict="store.conflictIds.has(lesson.id)"
            @edit="editor.openEdit"
          />
          <p v-if="!col.lessons.length" class="day-empty">没有课程</p>
          <button type="button" class="day-add" @click="add(col.day)">
            <Plus class="day-add-icon" />添加
          </button>
        </div>
      </section>
    </div>
  </el-scrollbar>
</template>

<style scoped>
.week-scroll {
  height: 100%;
}
.week {
  display: grid;
  grid-template-columns: repeat(7, minmax(128px, 1fr));
  gap: 10px;
  min-height: 100%;
  padding: 2px 2px 12px;
}
.day {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border-radius: 10px;
  border: 1px solid transparent;
}
.day.is-today {
  background: var(--today-bg);
  border-color: var(--el-color-primary-light-7);
}
.day-head {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 10px 10px 8px;
  white-space: nowrap;
  border-radius: 10px 10px 0 0;
  background: var(--page-bg);
}
.is-today .day-head {
  background: color-mix(in srgb, var(--el-color-primary) 8%, var(--page-bg));
}
.day-name {
  font-size: 15px;
  font-weight: 700;
}
.is-today .day-name {
  color: var(--el-color-primary);
}
.day-date {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.day-count {
  margin-left: auto;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.day-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0 6px 8px;
}
.day-empty {
  margin: 8px 0 0;
  font-size: 13px;
  text-align: center;
  color: var(--el-text-color-placeholder);
}
.day-add {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 6px;
  border: 1px dashed var(--el-border-color);
  border-radius: 8px;
  background: transparent;
  color: var(--el-text-color-secondary);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.day-add:hover {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary);
}
.day-add-icon {
  width: 14px;
}
</style>
