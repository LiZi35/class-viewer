<script setup lang="ts">
/**
 * 管理窗口外壳：顶部今日概况 + 标签页。
 * 排课流程拆成「时间表 → 课程表 → 课程编辑」三步，另有作业白板与设置。
 */
import { computed, onBeforeUnmount, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Notebook } from '@element-plus/icons-vue'
import { MANAGER_TABS, MANAGER_TAB_LABELS, type ManagerTab } from '@shared/ipc'
import { WEEKDAY_LABELS } from '@shared/types'
import { useCurrentLesson } from '@renderer/composables/useCurrentLesson'
import { useScheduleStore } from '@renderer/stores/schedule'
import { getApi, unwrap } from '@renderer/api'
import { dayjs, formatDuration } from '@renderer/utils/date'
import ScheduleView from './ScheduleView.vue'
import TimeSlotsView from './TimeSlotsView.vue'
import CoursesView from './CoursesView.vue'
import WhiteboardView from './WhiteboardView.vue'
import SettingsView from './SettingsView.vue'
import DataView from './DataView.vue'

const isTab = (value: unknown): value is ManagerTab => MANAGER_TABS.includes(value as ManagerTab)
const initial = new URLSearchParams(location.search).get('tab')
// 兼容旧版本通过 --manager=list 打开的入口
const initialTab: ManagerTab = initial === 'list' ? 'week' : isTab(initial) ? initial : 'week'
const tab = ref<ManagerTab>(initialTab)

// 管理窗口已打开时，挂件 / 托盘再次请求打开某个标签页
const stopNavigate = window.api?.onManagerNavigate((next) => {
  if (isTab(next)) tab.value = next
  else if (next === 'list') tab.value = 'week'
})
onBeforeUnmount(() => stopNavigate?.())

const schedule = useScheduleStore()
const { now, status, teachingWeek } = useCurrentLesson()

const summary = computed(() => {
  const current = status.value
  const today = `${dayjs(now.value).format('M月D日')} ${WEEKDAY_LABELS[current.weekday]}${teachingWeek.value ? `，第 ${teachingWeek.value} 周` : ''}`
  switch (current.phase) {
    case 'in-class':
      return `${today}，正在上「${current.current!.lesson.name}」，还剩 ${formatDuration(current.current!.remainingMs)}`
    case 'break':
      return `${today}，课间休息，「${current.next!.lesson.name}」${current.next!.lesson.start} 开始`
    case 'before-class':
      return `${today}，今天 ${current.todayLessons.length} 节课，第一节 ${current.next!.lesson.start} 开始`
    case 'finished':
      return `${today}，今天的课程已结束`
    case 'no-lesson-today':
      return `${today}，今天没有课程`
    default:
      return `${today}，还没有安排课程`
  }
})

async function openWhiteboard(): Promise<void> {
  try {
    await unwrap(getApi().openHomeworkDrawer())
  } catch (error) {
    ElMessage.error((error as Error).message)
  }
}
</script>

<template>
  <div class="manager">
    <header class="top">
      <div>
        <h1>课程管理</h1>
        <p class="summary">{{ summary }}</p>
      </div>
      <el-button :icon="Notebook" @click="openWhiteboard">打开右半屏白板</el-button>
    </header>

    <el-alert
      v-if="schedule.conflicts.length"
      class="conflict"
      type="warning"
      show-icon
      :closable="false"
    >
      <template #title>
        课程表中有 {{ schedule.conflicts.length }} 处时间冲突，挂件可能显示不准确。
        <el-link type="warning" @click="tab = 'week'">去课程表处理</el-link>
      </template>
    </el-alert>

    <el-tabs v-model="tab" class="tabs">
      <el-tab-pane :label="MANAGER_TAB_LABELS.slots" name="slots" lazy>
        <TimeSlotsView />
      </el-tab-pane>
      <el-tab-pane :label="MANAGER_TAB_LABELS.week" name="week" lazy>
        <ScheduleView @navigate="tab = $event" />
      </el-tab-pane>
      <el-tab-pane :label="MANAGER_TAB_LABELS.courses" name="courses" lazy>
        <CoursesView />
      </el-tab-pane>
      <el-tab-pane :label="MANAGER_TAB_LABELS.whiteboard" name="whiteboard" lazy>
        <WhiteboardView />
      </el-tab-pane>
      <el-tab-pane :label="MANAGER_TAB_LABELS.settings" name="settings" lazy>
        <SettingsView />
      </el-tab-pane>
      <el-tab-pane :label="MANAGER_TAB_LABELS.data" name="data" lazy>
        <DataView />
      </el-tab-pane>
    </el-tabs>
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
