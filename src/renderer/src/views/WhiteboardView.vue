<script setup lang="ts">
/**
 * 管理窗口中的作业白板页：与右半屏桌面白板共用同一套极简深灰画布，
 * 默认收起科目列表和 OCR 面板，底部提供与桌面白板一致的页面切换与识别入口。
 */
import { computed } from 'vue'
import { ElMessage } from 'element-plus'
import { Monitor, Notebook } from '@element-plus/icons-vue'
import { useScheduleStore } from '@renderer/stores/schedule'
import { useHomeworkBoards } from '@renderer/composables/useHomeworkBoards'
import { getApi, unwrap } from '@renderer/api'
import HomeworkBoard from '@renderer/components/whiteboard/HomeworkBoard.vue'

const schedule = useScheduleStore()
const { pages, activePage, activeBoard, activeKey, activeIndex, select, ensureActiveBoard, step } =
  useHomeworkBoards()

const autoCourses = computed(
  () => schedule.courses.filter((course) => course.autoExpandWhiteboard).length
)

async function openDesktopWhiteboard(): Promise<void> {
  try {
    await unwrap(getApi().openHomeworkDrawer(activePage.value?.courseId ?? null))
  } catch (error) {
    ElMessage.error((error as Error).message)
  }
}

function manageCourses(): void {
  void getApi().openManager('courses')
}
</script>

<template>
  <div class="whiteboard-view">
    <header class="wb-head">
      <div class="wb-title">
        <span class="wb-icon"><Notebook /></span>
        <div>
          <h1>作业白板</h1>
          <p>每个科目独立一页，手写内容与 OCR 文字都按科目保存</p>
        </div>
      </div>
      <el-button class="open-board-btn" :icon="Monitor" @click="openDesktopWhiteboard">
        在右半屏打开白板
      </el-button>
    </header>

    <div class="wb-tip">
      <span class="wb-tip-mark" aria-hidden="true" />
      <p>
        桌面白板会停靠在屏幕右半侧，可一边看课件一边书写。开启“自动展开白板”的课程会在上课时自动展示对应科目页，自习课也会自动展示；当前有
        <strong>{{ autoCourses }}</strong> 门课程已开启。
      </p>
      <button type="button" class="wb-tip-link" @click="manageCourses">去课程编辑</button>
    </div>

    <section class="board-panel">
      <HomeworkBoard
        :board="activeBoard"
        :ensure-board="ensureActiveBoard"
        :page-key="activeKey"
        :page-name="activePage?.name ?? '通用白板'"
        :page-color="activePage?.color ?? null"
        :pages="pages"
        :active-key="activeKey"
        :active-index="activeIndex"
        :closable="false"
        @select-page="select"
        @step-page="step"
        @manage-courses="manageCourses"
      />
    </section>
  </div>
</template>

<style scoped>
.whiteboard-view {
  display: flex;
  flex-direction: column;
  gap: 11px;
  height: 100%;
  min-height: 0;
  padding-top: 6px;
}
.wb-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex: none;
}
.wb-title {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.wb-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 6px;
  background: var(--el-fill-color);
  color: var(--el-text-color-primary);
}
.wb-icon svg {
  width: 21px;
  height: 21px;
}
.wb-title h1 {
  margin: 0;
  color: var(--el-text-color-primary);
  font-size: 20px;
  font-weight: 700;
}
.wb-title p {
  margin: 3px 0 0;
  overflow: hidden;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.open-board-btn {
  --el-button-bg-color: #0b7658;
  --el-button-border-color: #0b7658;
  --el-button-hover-bg-color: #0a6a4f;
  --el-button-hover-border-color: #0a6a4f;
  --el-button-active-bg-color: #085a43;
  --el-button-active-border-color: #085a43;
  --el-button-text-color: #ffffff;
  --el-button-hover-text-color: #ffffff;
  --el-button-active-text-color: #ffffff;
}
.wb-tip {
  display: flex;
  align-items: center;
  gap: 9px;
  flex: none;
  padding: 9px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
  font-size: 12px;
  line-height: 1.55;
}
.wb-tip-mark {
  flex: none;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #0b7658;
}
.wb-tip p {
  flex: 1;
  min-width: 0;
  margin: 0;
}
.wb-tip strong {
  color: #0b7658;
}
.wb-tip-link {
  flex: none;
  padding: 0;
  border: none;
  background: transparent;
  color: #0b7658;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.wb-tip-link:hover {
  text-decoration: underline;
}
.board-panel {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border-radius: 4px;
  background: #343434;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
}
@media (max-width: 1040px) {
  .wb-title p {
    display: none;
  }
}
</style>
