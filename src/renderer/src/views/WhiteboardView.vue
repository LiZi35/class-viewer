<script setup lang="ts">
/**
 * 管理窗口中的作业白板页：与挂件抽屉共用“每个科目一页”的数据与画布组件，
 * 方便在挂件隐藏时也能集中编辑；上课时抽屉会自动展示对应科目。
 */
import { computed } from 'vue'
import { ElMessage } from 'element-plus'
import { Notebook } from '@element-plus/icons-vue'
import { useScheduleStore } from '@renderer/stores/schedule'
import { useHomeworkBoards } from '@renderer/composables/useHomeworkBoards'
import { getApi, unwrap } from '@renderer/api'
import HomeworkBoard from '@renderer/components/whiteboard/HomeworkBoard.vue'

const schedule = useScheduleStore()
const { pages, activePage, activeBoard, activeKey, ensureActiveBoard } = useHomeworkBoards()

const autoCourses = computed(
  () => schedule.courses.filter((course) => course.autoExpandWhiteboard).length
)

async function openDrawer(): Promise<void> {
  try {
    await unwrap(getApi().openHomeworkDrawer(activePage.value?.courseId ?? null))
  } catch (error) {
    ElMessage.error((error as Error).message)
  }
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
      <div class="wb-actions">
        <el-select v-model="activeKey" class="board-select" size="small">
          <el-option v-for="page in pages" :key="page.key" :label="page.name" :value="page.key" />
        </el-select>
        <el-button :icon="Notebook" @click="openDrawer">在挂件抽屉中打开</el-button>
      </div>
    </header>

    <el-alert type="info" :closable="false" show-icon>
      <template #title>
        白板挂在挂件上以抽屉形式展开：课程编辑中开启“自动展开白板”的课程会在上课时自动展示对应科目页，自习课也会自动展示。
        当前有
        {{ autoCourses }} 门课程已开启自动展示。识别出的文字保存在数据文件里，可复制到其他位置。
      </template>
    </el-alert>

    <section class="board-panel">
      <HomeworkBoard
        :board="activeBoard"
        :ensure-board="ensureActiveBoard"
        :page-name="activePage?.name ?? '通用白板'"
      />
    </section>
  </div>
</template>

<style scoped>
.whiteboard-view {
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  min-height: 0;
  padding-top: 4px;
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
  width: 40px;
  height: 40px;
  flex: none;
  border-radius: 10px;
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}
.wb-icon svg {
  width: 22px;
  height: 22px;
}
.wb-title h1 {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
}
.wb-title p {
  margin: 3px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.wb-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.board-select {
  width: 150px;
}
.board-panel {
  display: flex;
  flex: 1;
  min-height: 0;
  padding: 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background: var(--panel-bg);
}
@media (max-width: 900px) {
  .wb-actions {
    flex-wrap: wrap;
    justify-content: flex-end;
  }
}
</style>
