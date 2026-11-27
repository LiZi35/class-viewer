<script setup lang="ts">
/**
 * 课程表：行是时间表节次，列是星期。
 * 在格子里选择“课程编辑”中添加的课程即可完成排课；清空下拉框可移除安排。
 */
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Plus, WarningFilled } from '@element-plus/icons-vue'
import type { ManagerTab } from '@shared/ipc'
import { WEEKDAYS, WEEKDAY_LABELS, type Lesson, type TimeSlot, type Weekday } from '@shared/types'
import { timeToMinutes } from '@shared/time'
import { useScheduleStore } from '@renderer/stores/schedule'
import { useCurrentLesson } from '@renderer/composables/useCurrentLesson'
import { dayjs } from '@renderer/utils/date'

const store = useScheduleStore()
const { now, status } = useCurrentLesson()
const emit = defineEmits<{ navigate: [ManagerTab] }>()

const slots = computed(() =>
  [...store.timeSlots].sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start))
)
const courses = computed(() =>
  [...store.courses].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
)
const days = computed(() => {
  const monday = dayjs(now.value).startOf('isoWeek')
  return WEEKDAYS.map((day) => ({
    day,
    label: WEEKDAY_LABELS[day],
    date: monday.add(day - 1, 'day').format('M/D'),
    isToday: day === status.value.weekday
  }))
})
const savingCell = ref('')

function entryFor(day: Weekday, slot: TimeSlot): Lesson | undefined {
  return store.entryFor(day, slot.id)
}

async function onSelect(day: Weekday, slot: TimeSlot, value: unknown): Promise<void> {
  const courseId = typeof value === 'string' ? value : ''
  const entry = store.entryFor(day, slot.id)
  if (!courseId) {
    if (!entry) return
    const key = `${day}-${slot.id}`
    savingCell.value = key
    try {
      await store.deleteScheduleEntry(entry.id)
    } catch (error) {
      ElMessage.error((error as Error).message)
    } finally {
      if (savingCell.value === key) savingCell.value = ''
    }
    return
  }
  if (entry?.courseId === courseId) return
  const key = `${day}-${slot.id}`
  savingCell.value = key
  try {
    await store.saveScheduleEntry({
      id: entry?.id,
      weekday: day,
      slotId: slot.id,
      courseId
    })
  } catch (error) {
    ElMessage.error((error as Error).message)
  } finally {
    if (savingCell.value === key) savingCell.value = ''
  }
}

function isCurrent(lessonId: string | undefined): boolean {
  return Boolean(lessonId && status.value.current?.lesson.id === lessonId)
}
</script>

<template>
  <div class="schedule">
    <div class="toolbar">
      <div class="intro">
        <h3>课程表</h3>
        <p>在时间表的节次上给每天选择课程。修改课程编辑或时间表后，这里会同步更新。</p>
      </div>
      <div class="actions">
        <el-button :icon="Plus" @click="emit('navigate', 'courses')">添加课程</el-button>
      </div>
    </div>

    <el-empty v-if="!slots.length" description="还没有时间表节次，请先创建时间表" :image-size="90">
      <el-button type="primary" @click="emit('navigate', 'slots')">去时间表</el-button>
    </el-empty>
    <el-empty
      v-else-if="!courses.length"
      description="还没有可选择的课程，请先在课程编辑中添加课程"
      :image-size="90"
    >
      <el-button type="primary" @click="emit('navigate', 'courses')">去课程编辑</el-button>
    </el-empty>

    <div v-else class="board-wrap">
      <div class="board">
        <div class="corner">节次 / 星期</div>
        <div
          v-for="day in days"
          :key="day.day"
          class="day-head"
          :class="{ 'is-today': day.isToday }"
        >
          <span class="day-name">{{ day.label }}</span>
          <span class="day-date digits">{{ day.date }}</span>
        </div>

        <template v-for="slot in slots" :key="slot.id">
          <div class="slot-head">
            <div class="slot-title">
              <span class="slot-name">{{ slot.name }}</span>
            </div>
            <span class="slot-time digits">{{ slot.start }}–{{ slot.end }}</span>
          </div>
          <div
            v-for="day in days"
            :key="`${day.day}-${slot.id}`"
            class="cell"
            :class="{
              'is-today': day.isToday,
              'is-current': isCurrent(entryFor(day.day, slot)?.id),
              'is-conflict':
                entryFor(day.day, slot) && store.conflictIds.has(entryFor(day.day, slot)!.id)
            }"
            :title="entryFor(day.day, slot)?.note || undefined"
          >
            <el-select
              :model-value="entryFor(day.day, slot)?.courseId ?? ''"
              class="cell-select"
              size="small"
              clearable
              filterable
              placeholder="+ 选择课程"
              :loading="savingCell === `${day.day}-${slot.id}`"
              @change="onSelect(day.day, slot, $event)"
            >
              <el-option
                v-for="course in courses"
                :key="course.id"
                :label="course.name"
                :value="course.id"
              >
                <span class="option">
                  <i class="dot" :style="{ background: course.color }" />
                  <span>{{ course.name }}</span>
                  <em v-if="course.teacher">{{ course.teacher }}</em>
                </span>
              </el-option>
            </el-select>
            <span v-if="entryFor(day.day, slot)?.teacher" class="cell-meta">
              {{ entryFor(day.day, slot)?.teacher }}
            </span>
            <WarningFilled
              v-if="entryFor(day.day, slot) && store.conflictIds.has(entryFor(day.day, slot)!.id)"
              class="cell-warn"
              title="与同一天的其他课程时间重叠"
            />
          </div>
        </template>
      </div>
    </div>

    <p class="footnote">
      提示：要修改课程名称、教师或颜色，请到「课程编辑」；要修改作息时间，请到「时间表」。 今天共
      {{ status.todayLessons.length }} 节课<template v-if="status.current">
        ，正在上「{{ status.current.lesson.name }}」</template
      >。
    </p>
  </div>
</template>

<style scoped>
.schedule {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
}
.toolbar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}
.intro h3 {
  margin: 0;
  font-size: 16px;
}
.intro p {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.actions {
  flex: none;
}
.board-wrap {
  flex: 1;
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background: var(--panel-bg);
}
.board {
  display: grid;
  grid-template-columns: 118px repeat(7, minmax(136px, 1fr));
  min-width: 1080px;
}
.corner,
.day-head,
.slot-head {
  position: sticky;
  top: 0;
  z-index: 2;
  background: var(--panel-bg);
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.corner {
  left: 0;
  z-index: 4;
  display: flex;
  align-items: center;
  padding: 0 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.day-head {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 10px 12px 9px;
}
.day-head.is-today {
  background: color-mix(in srgb, var(--el-color-primary) 10%, var(--panel-bg));
}
.day-name {
  font-size: 14px;
  font-weight: 700;
}
.day-head.is-today .day-name {
  color: var(--el-color-primary);
}
.day-date {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.slot-head {
  left: 0;
  z-index: 3;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  padding: 8px 12px;
}
.slot-title {
  display: flex;
  align-items: center;
  gap: 6px;
}
.slot-name {
  font-size: 13px;
  font-weight: 600;
}
.slot-time {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.cell {
  position: relative;
  display: flex;
  align-items: center;
  min-height: 64px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  border-left: 1px solid var(--el-border-color-lighter);
  background: var(--panel-bg);
}
.cell.is-today {
  background: color-mix(in srgb, var(--el-color-primary) 5%, var(--panel-bg));
}
.cell.is-current {
  box-shadow: inset 0 0 0 2px var(--el-color-primary);
}
.cell.is-conflict {
  box-shadow: inset 0 0 0 2px var(--bell);
}
.cell-select {
  width: 100%;
}
.cell-select :deep(.el-select__wrapper) {
  box-shadow: none;
  background: transparent;
}
.cell-select :deep(.el-select__wrapper:hover) {
  background: var(--el-fill-color-light);
}
.cell-meta {
  position: absolute;
  left: 12px;
  bottom: 3px;
  max-width: calc(100% - 24px);
  font-size: 11px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}
.cell-warn {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 12px;
  color: var(--bell);
  pointer-events: none;
}
.option {
  display: flex;
  align-items: center;
  gap: 8px;
}
.option em {
  margin-left: auto;
  font-style: normal;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
}
.footnote {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.digits {
  font-family: var(--font-digits);
  font-variant-numeric: tabular-nums;
}
</style>
