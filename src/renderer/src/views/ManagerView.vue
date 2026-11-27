<script setup lang="ts">
/**
 * 管理窗口外壳：顶部今日概况 + 四个标签页。
 */
import { computed, onBeforeUnmount, ref } from 'vue'
import { Plus } from '@element-plus/icons-vue'
import { MANAGER_TABS, type ManagerTab } from '@shared/ipc'
import { WEEKDAY_LABELS } from '@shared/types'
import { useCurrentLesson } from '@renderer/composables/useCurrentLesson'
import { useLessonEditor } from '@renderer/composables/useLessonEditor'
import { useScheduleStore } from '@renderer/stores/schedule'
import { dayjs, formatDuration } from '@renderer/utils/date'
import ScheduleView from './ScheduleView.vue'
import LessonListView from './LessonListView.vue'
import SettingsView from './SettingsView.vue'
import DataView from './DataView.vue'
import LessonFormDialog from '@renderer/components/schedule/LessonFormDialog.vue'

const isTab = (v: unknown): v is ManagerTab => MANAGER_TABS.includes(v as ManagerTab)
const initial = new URLSearchParams(location.search).get('tab')
const tab = ref<ManagerTab>(isTab(initial) ? initial : 'week')

// 管理窗口已打开时，挂件 / 托盘再次请求打开某个标签页
const stopNavigate = window.api?.onManagerNavigate((t) => {
  if (isTab(t)) tab.value = t
})
onBeforeUnmount(() => stopNavigate?.())

const schedule = useScheduleStore()
const { now, status, teachingWeek } = useCurrentLesson()
const editor = useLessonEditor()

const summary = computed(() => {
  const s = status.value
  const today = `${dayjs(now.value).format('M月D日')} ${WEEKDAY_LABELS[s.weekday]}${teachingWeek.value ? `，第 ${teachingWeek.value} 周` : ''}`
  switch (s.phase) {
    case 'in-class':
      return `${today}，正在上「${s.current!.lesson.name}」，还剩 ${formatDuration(s.current!.remainingMs)}`
    case 'break':
      return `${today}，课间休息，「${s.next!.lesson.name}」${s.next!.lesson.start} 开始`
    case 'before-class':
      return `${today}，今天 ${s.todayLessons.length} 节课，第一节 ${s.next!.lesson.start} 开始`
    case 'finished':
      return `${today}，今天的课程已结束`
    case 'no-lesson-today':
      return `${today}，今天没有课程`
    default:
      return `${today}，还没有添加课程`
  }
})

function addLesson(): void {
  editor.openCreate(status.value.weekday)
}
</script>

<template>
  <div class="manager">
    <header class="top">
      <div>
        <h1>课程表</h1>
        <p class="summary">{{ summary }}</p>
      </div>
      <el-button type="primary" :icon="Plus" @click="addLesson">添加课程</el-button>
    </header>

    <el-alert
      v-if="schedule.conflicts.length && tab !== 'list'"
      class="conflict"
      type="warning"
      show-icon
      :closable="false"
    >
      <template #title>
        课程表中有 {{ schedule.conflicts.length }} 处时间冲突，挂件可能显示不准确。
        <el-link type="warning" @click="tab = 'list'">去课程列表处理</el-link>
      </template>
    </el-alert>

    <el-tabs v-model="tab" class="tabs">
      <el-tab-pane label="周课表" name="week" lazy><ScheduleView /></el-tab-pane>
      <el-tab-pane label="课程列表" name="list" lazy><LessonListView /></el-tab-pane>
      <el-tab-pane label="个性化设置" name="settings" lazy><SettingsView /></el-tab-pane>
      <el-tab-pane label="数据管理" name="data" lazy><DataView /></el-tab-pane>
    </el-tabs>

    <LessonFormDialog />
  </div>
</template>

<style scoped>
.manager {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 18px 24px 0;
}
.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
h1 {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
}
.summary {
  margin: 4px 0 0;
  font-size: 14px;
  color: var(--el-text-color-regular);
}
.conflict {
  margin-top: 12px;
}
.tabs {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  margin-top: 6px;
}
.tabs :deep(.el-tabs__content) {
  flex: 1;
  min-height: 0;
}
.tabs :deep(.el-tab-pane) {
  height: 100%;
}
</style>
