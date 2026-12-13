<script setup lang="ts">
/**
 * 顶部挂件：时钟 | 当天全部课程 | 倒计时与下一节 | 操作按钮。
 * 整张卡片是拖动区域（-webkit-app-region: drag），按钮区域排除在外。
 * 作业白板不再是独立窗口，而是作为抽屉从卡片下方展开（窗口由主进程临时加高）。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { Minus, Notebook, Setting, WarningFilled } from '@element-plus/icons-vue'
import type { HomeworkDrawerState } from '@shared/types'
import type { ManagerTab } from '@shared/ipc'
import { WIDGET_SIZES } from '@shared/layout'
import { useCurrentLesson } from '@renderer/composables/useCurrentLesson'
import { useScheduleStore } from '@renderer/stores/schedule'
import { useSettingsStore } from '@renderer/stores/settings'
import { getApi, unwrap } from '@renderer/api'
import ClockPanel from '@renderer/components/widget/ClockPanel.vue'
import TodayStrip from '@renderer/components/widget/TodayStrip.vue'
import StatusPanel from '@renderer/components/widget/StatusPanel.vue'
import HomeworkDrawer from '@renderer/components/whiteboard/HomeworkDrawer.vue'

const { now, status, teachingWeek } = useCurrentLesson()
const { settings } = storeToRefs(useSettingsStore())
const schedule = useScheduleStore()

const CLOSED_DRAWER: HomeworkDrawerState = {
  open: false,
  courseId: null,
  auto: false,
  placement: 'down'
}
const drawer = ref<HomeworkDrawerState>({ ...CLOSED_DRAWER })
const barHeight = computed(() => WIDGET_SIZES[settings.value.widgetSize].height)
let stopDrawerEvent: (() => void) | null = null

function openManager(tab: ManagerTab): void {
  void getApi().openManager(tab)
}
function hide(): void {
  void getApi().hideWidget()
}
function toggleHomeworkDrawer(): void {
  void getApi().toggleHomeworkDrawer()
}
function closeDrawer(): void {
  void getApi().closeHomeworkDrawer()
}

onMounted(() => {
  if (!window.api) return
  stopDrawerEvent = window.api.onHomeworkDrawerChanged((next) => {
    drawer.value = next
  })
  // 抽屉可能在本页面加载完成前就已经（自动）展开，主动取一次当前状态
  void unwrap(getApi().getHomeworkDrawerState())
    .then((state) => (drawer.value = state))
    .catch(() => {})
})

onBeforeUnmount(() => stopDrawerEvent?.())
</script>

<template>
  <div
    class="widget-shell"
    :class="{ 'is-up': drawer.placement === 'up', 'is-drawer-open': drawer.open }"
    :style="{ '--bar-height': `${barHeight}px` }"
  >
    <main class="widget" :class="`phase-${status.phase}`">
      <ClockPanel :now="now" :teaching-week="teachingWeek" />
      <span class="widget-divider" />
      <TodayStrip
        :status="status"
        :show-teacher="settings.showTeacher"
        @manage="openManager('week')"
      />
      <StatusPanel :status="status" :settings="settings" />

      <nav class="widget-actions">
        <button
          v-if="schedule.conflicts.length"
          class="widget-btn is-warning"
          :title="`课程表中有 ${schedule.conflicts.length} 处时间冲突，点击查看`"
          @click="openManager('week')"
        >
          <WarningFilled />
        </button>
        <button
          class="widget-btn"
          :class="{ 'is-active': drawer.open }"
          :aria-pressed="drawer.open"
          :title="drawer.open ? '收起作业白板（Ctrl+Alt+B）' : '作业白板（Ctrl+Alt+B）'"
          @click="toggleHomeworkDrawer"
        >
          <Notebook />
        </button>
        <button
          class="widget-btn"
          title="课程管理与设置（Ctrl+Alt+L）"
          @click="openManager('week')"
        >
          <Setting />
        </button>
        <button class="widget-btn" title="隐藏挂件（Ctrl+Alt+K 或托盘图标可恢复）" @click="hide">
          <Minus />
        </button>
      </nav>
    </main>

    <Transition name="drawer">
      <HomeworkDrawer v-if="drawer.open" :state="drawer" @close="closeDrawer" />
    </Transition>
  </div>
</template>

<style scoped>
.widget-shell {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
/* 挂件靠近屏幕底部时抽屉向上展开：卡片放到最下面 */
.widget-shell.is-up {
  flex-direction: column-reverse;
}
.widget {
  position: relative;
  flex: none;
  display: flex;
  align-items: stretch;
  gap: 0.8em;
  height: calc(var(--bar-height, 76px) - 0.92em);
  margin: 0.46em;
  padding: 0.45em 0.4em 0.45em 1em;
  border-radius: 0.7em;
  background: rgba(var(--surface-rgb), var(--widget-opacity, 0.96));
  border: 1px solid var(--hairline);
  box-shadow: 0 0.15em 0.45em rgba(0, 0, 0, 0.16);
  color: var(--ink);
  -webkit-app-region: drag;
}
.widget-divider {
  width: 1px;
  margin: 0.3em 0;
  background: var(--hairline);
}
.widget-actions {
  display: grid;
  grid-template-columns: repeat(2, 1.6em);
  align-content: center;
  justify-content: center;
  gap: 0.1em;
  -webkit-app-region: no-drag;
}
.widget-btn {
  display: grid;
  place-items: center;
  width: 1.6em;
  height: 1.5em;
  padding: 0;
  border: none;
  border-radius: 0.35em;
  background: transparent;
  color: var(--ink-muted);
  cursor: pointer;
}
.widget-btn svg {
  width: 1.05em;
  height: 1.05em;
}
.widget-btn:hover {
  background: var(--hover);
  color: var(--ink);
}
.widget-btn.is-active {
  background: var(--ink);
  color: var(--surface-solid);
}
.widget-btn:focus-visible {
  outline: 2px solid var(--ink);
  outline-offset: 1px;
}
.widget-btn.is-warning {
  color: var(--bell-ink);
}
</style>
