<script setup lang="ts">
/**
 * 作业白板抽屉：从挂件下方展开，左侧是科目页签（每个科目一页），右侧是该科目白板。
 * 支持键盘 Esc 收起、PageUp / PageDown 翻页。
 */
import { computed, onBeforeUnmount, onMounted, watch } from 'vue'
import { Close, Notebook, Plus } from '@element-plus/icons-vue'
import type { HomeworkDrawerState } from '@shared/types'
import { useScheduleStore } from '@renderer/stores/schedule'
import { useHomeworkBoards } from '@renderer/composables/useHomeworkBoards'
import { useCurrentLesson } from '@renderer/composables/useCurrentLesson'
import { getApi } from '@renderer/api'
import HomeworkBoard from './HomeworkBoard.vue'

const props = defineProps<{ state: HomeworkDrawerState }>()
const emit = defineEmits<{ close: [] }>()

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

const lessonSummary = computed(() => {
  const current = status.value
  if (current.phase === 'in-class' && current.current) {
    const lesson = current.current.lesson
    return `正在上「${lesson.name}」 ${lesson.start}–${lesson.end}`
  }
  if (current.phase === 'break' && current.next) {
    return `课间 · 下一节 ${current.next.lesson.name} ${current.next.lesson.start}`
  }
  if (current.phase === 'before-class' && current.next) {
    return `今天第一节 ${current.next.lesson.name} ${current.next.lesson.start}`
  }
  if (current.phase === 'finished') return '今天的课程已结束'
  if (current.phase === 'no-lesson-today') return '今天没有课程'
  return '还没有课程'
})

/** 抽屉打开时决定展示哪一页：主进程指定的科目 > 当前课程 > 通用白板 */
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

watch(
  () => [props.state.open, props.state.courseId] as const,
  ([open, courseId]) => {
    if (open) syncFromState(courseId)
  },
  { immediate: true }
)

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
    emit('close')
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

function addCourses(): void {
  void getApi().openManager('courses')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <section
    class="homework-drawer"
    :class="{ 'is-up': state.placement === 'up' }"
    role="dialog"
    aria-label="作业白板抽屉"
  >
    <header class="drawer-head">
      <div class="drawer-title">
        <span class="drawer-icon"><Notebook /></span>
        <div class="drawer-text">
          <h2>作业白板</h2>
          <p>
            <span>{{ lessonSummary }}</span>
            <template v-if="state.auto">
              <span class="drawer-sep">·</span>
              <span class="drawer-auto">课程自动展示</span>
            </template>
          </p>
        </div>
      </div>
      <div class="drawer-actions">
        <span class="page-indicator digits">{{ activeIndex + 1 }} / {{ pages.length }}</span>
        <button
          type="button"
          class="drawer-btn"
          :disabled="activeIndex <= 0"
          title="上一页（PageUp）"
          aria-label="上一页"
          @click="step(-1)"
        >
          ‹
        </button>
        <button
          type="button"
          class="drawer-btn"
          :disabled="activeIndex >= pages.length - 1"
          title="下一页（PageDown）"
          aria-label="下一页"
          @click="step(1)"
        >
          ›
        </button>
        <button
          type="button"
          class="drawer-btn is-close"
          title="收起白板（Esc）"
          aria-label="收起白板"
          @click="emit('close')"
        >
          <Close />
        </button>
      </div>
    </header>

    <div class="drawer-body">
      <nav class="page-rail" aria-label="科目白板">
        <button
          v-for="page in pages"
          :key="page.key"
          type="button"
          class="page-item"
          :class="{ active: page.key === activeKey, orphan: page.orphan }"
          :title="page.orphan ? `${page.name}（课程已删除）` : page.name"
          @click="select(page.key)"
        >
          <span
            class="page-dot"
            :style="{ background: page.color ?? 'var(--drawer-muted)' }"
            :class="{ hollow: !page.color }"
          />
          <span class="page-name">{{ page.name }}</span>
          <span v-if="page.board?.ocrText" class="page-flag" title="这一页有识别出的文字">字</span>
          <span
            v-else-if="!page.board?.strokes.length && !page.orphan"
            class="page-flag is-empty"
          />
        </button>
        <button type="button" class="page-add" title="在课程编辑中添加科目" @click="addCourses">
          <Plus />科目
        </button>
      </nav>

      <HomeworkBoard
        :board="activeBoard"
        :ensure-board="ensureActiveBoard"
        :page-name="activePage?.name ?? '通用白板'"
      />
    </div>
  </section>
</template>

<style scoped>
.homework-drawer {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1;
  min-width: 0;
  min-height: 0;
  margin: 0 0.46em 0.46em;
  padding: 10px 12px 12px;
  border: 1px solid var(--hairline);
  border-radius: 0.7em;
  background: rgba(var(--surface-rgb), 0.985);
  color: var(--ink);
  font-size: 14px;
  box-shadow: 0 0.35em 0.9em rgba(0, 0, 0, 0.18);
  -webkit-app-region: no-drag;
  overflow: hidden;
}
.homework-drawer.is-up {
  margin: 0.46em 0.46em 0;
}
.drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex: none;
}
.drawer-title {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.drawer-icon {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  flex: none;
  border-radius: 8px;
  background: var(--hover);
  color: var(--ink);
}
.drawer-icon svg {
  width: 17px;
  height: 17px;
}
.drawer-text {
  min-width: 0;
}
.drawer-text h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
}
.drawer-text p {
  margin: 2px 0 0;
  font-size: 11px;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.drawer-sep {
  margin: 0 5px;
}
.drawer-auto {
  color: var(--ink-soft);
}
.drawer-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.page-indicator {
  margin-right: 4px;
  font-size: 11px;
  color: var(--ink-muted);
}
.drawer-btn {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--hairline);
  border-radius: 6px;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}
.drawer-btn svg {
  width: 14px;
  height: 14px;
}
.drawer-btn:hover:not(:disabled) {
  background: var(--hover);
}
.drawer-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.drawer-btn.is-close:hover {
  background: rgba(229, 72, 77, 0.12);
  color: #e5484d;
}
.drawer-body {
  display: flex;
  gap: 10px;
  flex: 1;
  min-height: 0;
}
.page-rail {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: none;
  width: 132px;
  padding-right: 8px;
  border-right: 1px solid var(--hairline);
  overflow-y: auto;
}
.page-item {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: none;
  width: 100%;
  height: 28px;
  padding: 0 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--ink-soft);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.page-item:hover {
  background: var(--hover);
  color: var(--ink);
}
.page-item.active {
  background: var(--ink);
  color: var(--surface-solid);
}
.page-item.orphan {
  opacity: 0.7;
}
.page-dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
}
.page-dot.hollow {
  border: 1px dashed var(--ink-muted);
  background: transparent;
}
.page-name {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.page-flag {
  flex: none;
  font-size: 10px;
  opacity: 0.75;
}
.page-flag.is-empty {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.25;
}
.page-add {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
  height: 26px;
  margin-top: 4px;
  padding: 0 8px;
  border: 1px dashed var(--hairline);
  border-radius: 6px;
  background: transparent;
  color: var(--ink-muted);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.page-add svg {
  width: 12px;
  height: 12px;
}
.page-add:hover {
  color: var(--ink);
  border-color: var(--ink-muted);
}
/* 抽屉滑入 / 滑出：与主进程缩小窗口的时机配合 */
.drawer-enter-active,
.drawer-leave-active {
  transition:
    transform 0.18s ease,
    opacity 0.18s ease;
}
.drawer-enter-from,
.drawer-leave-to {
  transform: translateY(-10px);
  opacity: 0;
}
.homework-drawer.is-up.drawer-enter-from,
.homework-drawer.is-up.drawer-leave-to {
  transform: translateY(10px);
}
@media (max-width: 900px) {
  .page-rail {
    width: 108px;
  }
  .drawer-text p {
    display: none;
  }
}
</style>
