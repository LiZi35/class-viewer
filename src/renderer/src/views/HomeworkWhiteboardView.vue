<script setup lang="ts">
/**
 * 独立右半屏作业白板的窗口外壳：
 * 白板本身（深灰画布与底部浅色工具组）由 HomeworkBoard 统一渲染，
 * 这里负责窗口状态同步、科目切换、翻页 / 收起快捷键和文档标题。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { HomeworkDrawerState } from '@shared/types'
import { useScheduleStore } from '@renderer/stores/schedule'
import { useHomeworkBoards } from '@renderer/composables/useHomeworkBoards'
import { useCurrentLesson } from '@renderer/composables/useCurrentLesson'
import { getApi, unwrap } from '@renderer/api'
import HomeworkBoard from '@renderer/components/whiteboard/HomeworkBoard.vue'

const schedule = useScheduleStore()
const { status } = useCurrentLesson()
const {
  pages,
  activePage,
  activeBoard,
  activeKey,
  activeIndex,
  select,
  selectCourse,
  ensureActiveBoard,
  step
} = useHomeworkBoards()

const drawer = ref<HomeworkDrawerState>({ open: false, courseId: null, auto: false })
let stopDrawerEvent: (() => void) | null = null

const pageHint = computed(() => {
  const page = activePage.value
  if (!page) return '选择科目开始书写'
  if (page.orphan) return `${page.name} · 原课程已删除，内容仍保留`
  return `${page.name} · 作业白板`
})

/** 打开白板时决定展示哪一页：主进程指定的科目 > 当前课程 > 通用白板 */
function syncFromState(courseId: string | null): void {
  if (courseId) {
    selectCourse(courseId)
    return
  }
  const lesson = status.value.current?.lesson ?? null
  const resolved = lesson
    ? (lesson.courseId ??
      schedule.courses.find((course) => course.name === lesson.name)?.id ??
      null)
    : null
  select(resolved)
}

function applyState(next: HomeworkDrawerState): void {
  drawer.value = next
  if (next.open) syncFromState(next.courseId)
}

function closeWhiteboard(): void {
  void unwrap(getApi().closeHomeworkDrawer()).catch(() => {})
}

function manageCourses(): void {
  void getApi().openManager('courses')
}

function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  if (!element) return false
  return (
    element.tagName === 'INPUT' ||
    element.tagName === 'TEXTAREA' ||
    element.isContentEditable === true
  )
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    closeWhiteboard()
    return
  }
  if (isTyping(event.target)) return
  if (event.key === 'PageDown') {
    event.preventDefault()
    step(1)
  } else if (event.key === 'PageUp') {
    event.preventDefault()
    step(-1)
  }
}

watch(
  () => activePage.value?.name,
  (name) => {
    document.title = name ? `作业白板 · ${name}` : '作业白板'
  },
  { immediate: true }
)

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  if (!window.api) return
  stopDrawerEvent = window.api.onHomeworkDrawerChanged(applyState)
  void unwrap(getApi().getHomeworkDrawerState())
    .then(applyState)
    .catch(() => {})
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  stopDrawerEvent?.()
})
</script>

<template>
  <div class="homework-whiteboard" :aria-label="pageHint">
    <HomeworkBoard
      :board="activeBoard"
      :ensure-board="ensureActiveBoard"
      :page-key="activeKey"
      :page-name="activePage?.name ?? '通用白板'"
      :pages="pages"
      :active-key="activeKey"
      :active-index="activeIndex"
      :closable="true"
      :auto="drawer.auto"
      @select-page="select"
      @step-page="step"
      @manage-courses="manageCourses"
      @close="closeWhiteboard"
    />
  </div>
</template>

<style scoped>
.homework-whiteboard {
  display: flex;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #343434;
  color: #f2f2f2;
  animation: wb-fade-in 0.18s ease both;
}
@keyframes wb-fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .homework-whiteboard {
    animation: none;
  }
}
</style>
