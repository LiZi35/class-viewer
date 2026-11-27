<script setup lang="ts">
/**
 * 一栏展示当天全部课程：已结束变灰，正在上的课反白并显示进度，下一节加边框。
 */
import type { ScheduleStatus } from '@renderer/services/scheduleService'
import { dayjs } from '@renderer/utils/date'

defineProps<{ status: ScheduleStatus; showTeacher: boolean }>()
const emit = defineEmits<{ manage: [] }>()
</script>

<template>
  <ol v-if="status.timeline.length" class="strip" aria-label="今日课程">
    <li
      v-for="item in status.timeline"
      :key="item.lesson.id"
      class="cell"
      :class="`is-${item.state}`"
      :title="item.lesson.note || undefined"
    >
      <span class="cell-name">{{ item.lesson.name }}</span>
      <span class="cell-sub digits">
        <template v-if="item.state === 'current'">
          {{ item.lesson.start }}–{{ item.lesson.end }}
          <span v-if="showTeacher && item.lesson.teacher" class="cell-teacher">{{
            item.lesson.teacher
          }}</span>
        </template>
        <template v-else>{{ item.lesson.start }}</template>
      </span>
      <span
        v-if="item.state === 'current' && status.current"
        class="cell-progress"
        :style="{ transform: `scaleX(${status.current.progress})` }"
      />
    </li>
  </ol>

  <div v-else class="strip-empty">
    <template v-if="status.phase === 'empty'">
      <span class="strip-empty-title">还没有课程</span>
      <button class="strip-link" @click="emit('manage')">添加课程</button>
    </template>
    <template v-else>
      <span class="strip-empty-title">今日无课程安排</span>
      <span class="strip-empty-sub">{{ dayjs(status.now).format('M月D日 dddd') }}</span>
    </template>
  </div>
</template>

<style scoped>
.strip {
  display: flex;
  align-items: stretch;
  gap: 0.25em;
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}
.cell {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  flex: 1 1 0;
  min-width: 0;
  padding: 0 0.35em;
  border: 1px solid transparent;
  border-radius: 0.45em;
  color: var(--ink);
  overflow: hidden;
}
.cell-name {
  max-width: 100%;
  font-size: 1.3em;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cell-sub {
  max-width: 100%;
  margin-top: 0.2em;
  font-size: 0.82em;
  color: var(--ink-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cell-teacher {
  margin-left: 0.4em;
  font-family: var(--font-ui);
}

/* 已结束：变灰 */
.cell.is-past,
.cell.is-past .cell-sub {
  color: var(--ink-muted);
}
.cell.is-past .cell-name {
  font-weight: 400;
}

/* 下一节：细边框提示 */
.cell.is-next {
  border-color: var(--ink);
}

/* 正在上课：反白，并占据更多宽度以显示完整时间与教师 */
.cell.is-current {
  flex-grow: 2.2;
  background: var(--ink);
  color: var(--surface-solid);
}
.cell.is-current .cell-sub {
  color: var(--surface-solid);
  opacity: 0.8;
}
.cell-progress {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 0.22em;
  transform-origin: left center;
  background: var(--surface-solid);
  opacity: 0.75;
  transition: transform 1s linear;
}

.strip-empty {
  display: flex;
  align-items: center;
  gap: 1em;
  flex: 1;
  min-width: 0;
  padding-left: 0.4em;
}
.strip-empty-title {
  font-size: 1.3em;
  font-weight: 600;
  color: var(--ink);
}
.strip-empty-sub {
  color: var(--ink-soft);
}
.strip-link {
  -webkit-app-region: no-drag;
  padding: 0.15em 0.8em;
  border: 1px solid var(--ink);
  border-radius: 0.4em;
  background: transparent;
  color: var(--ink);
  font: inherit;
  cursor: pointer;
}
.strip-link:hover {
  background: var(--hover);
}
</style>
