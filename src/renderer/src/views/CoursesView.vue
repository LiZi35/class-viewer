<script setup lang="ts">
/**
 * 课程编辑：维护课程表上可选择的课程。
 * 每门课可以设置开始时自动展示右半屏作业白板；自习课默认也会自动展示。
 */
import { computed, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { EditPen, Notebook, Plus } from '@element-plus/icons-vue'
import type { Course } from '@shared/types'
import { useScheduleStore } from '@renderer/stores/schedule'
import { getApi, unwrap } from '@renderer/api'
import CourseDialog from '@renderer/components/schedule/CourseDialog.vue'

const store = useScheduleStore()
const dialogVisible = ref(false)
const editing = ref<Course | null>(null)

const courses = computed(() =>
  [...store.courses].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
)
const autoWhiteboardCount = computed(
  () => store.courses.filter((course) => course.autoExpandWhiteboard).length
)

function openCreate(): void {
  editing.value = null
  dialogVisible.value = true
}

function openEdit(course: Course): void {
  editing.value = course
  dialogVisible.value = true
}

async function remove(course: Course): Promise<void> {
  try {
    await ElMessageBox.confirm(`删除课程「${course.name}」？`, '删除课程', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消'
    })
  } catch {
    return
  }
  try {
    await store.deleteCourse(course.id)
    ElMessage.success('课程已删除')
  } catch (error) {
    ElMessage.error((error as Error).message)
  }
}

async function openWhiteboard(): Promise<void> {
  try {
    await unwrap(getApi().openHomeworkDrawer())
  } catch (error) {
    ElMessage.error((error as Error).message)
  }
}
</script>

<template>
  <div class="courses">
    <div class="toolbar">
      <div class="intro">
        <h3>课程编辑</h3>
        <p>这里维护的是课程“字典”。课程表从这些课程中选择，同一门课可以排在多天多节。</p>
      </div>
      <div class="actions">
        <el-button :icon="Notebook" @click="openWhiteboard">打开右半屏白板</el-button>
        <el-button type="primary" :icon="Plus" @click="openCreate">添加课程</el-button>
      </div>
    </div>

    <el-alert type="info" :closable="false" show-icon>
      <template #title>
        作业白板按科目分页，会在屏幕右半侧独立展开。在课程上开启“自动展开白板”后，该课开始时会自动展示对应科目的白板；自习课也会自动展示。当前有
        {{ autoWhiteboardCount }} 门课程已开启自动展开。
      </template>
    </el-alert>

    <el-empty v-if="!courses.length" description="还没有课程，点击右上角添加" :image-size="90">
      <el-button type="primary" :icon="Plus" @click="openCreate">添加第一门课程</el-button>
    </el-empty>

    <div v-else class="grid">
      <article
        v-for="course in courses"
        :key="course.id"
        class="card"
        :style="{ '--accent': course.color }"
        @click="openEdit(course)"
      >
        <header class="card-head">
          <i class="dot" />
          <h3>{{ course.name }}</h3>
          <el-tag v-if="course.autoExpandWhiteboard" size="small" type="warning" round
            >自动白板</el-tag
          >
        </header>
        <p class="card-meta">
          <span v-if="course.teacher">{{ course.teacher }}</span>
          <span v-if="course.room">{{ course.room }}</span>
          <span v-if="!course.teacher && !course.room" class="muted">未填写教师 / 教室</span>
        </p>
        <p v-if="course.note" class="card-note">{{ course.note }}</p>
        <footer class="card-foot">
          <span>课程表中已排 {{ store.usedCourseCounts.get(course.id) ?? 0 }} 节</span>
          <span class="card-actions">
            <el-button link type="primary" :icon="EditPen" @click.stop="openEdit(course)"
              >编辑</el-button
            >
            <el-button link type="danger" @click.stop="remove(course)">删除</el-button>
          </span>
        </footer>
      </article>
    </div>

    <CourseDialog v-model="dialogVisible" :course="editing" />
  </div>
</template>

<style scoped>
.courses {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  overflow-y: auto;
  padding-bottom: 20px;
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
  display: flex;
  gap: 8px;
  flex: none;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(270px, 1fr));
  gap: 12px;
}
.card {
  position: relative;
  padding: 14px 16px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background: var(--panel-bg);
  cursor: pointer;
  overflow: hidden;
  transition:
    border-color 0.15s,
    box-shadow 0.15s;
}
.card::before {
  content: '';
  position: absolute;
  inset: 0 auto 0 0;
  width: 4px;
  background: var(--accent);
}
.card:hover {
  border-color: var(--accent);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
}
.card-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding-left: 6px;
}
.dot {
  width: 10px;
  height: 10px;
  flex: none;
  border-radius: 50%;
  background: var(--accent);
}
.card-head h3 {
  margin: 0;
  font-size: 16px;
}
.card-meta {
  display: flex;
  gap: 10px;
  margin: 8px 0 0 18px;
  font-size: 12px;
  color: var(--el-text-color-regular);
}
.muted {
  color: var(--el-text-color-placeholder);
}
.card-note {
  margin: 8px 0 0 18px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 12px;
  padding-left: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.card-actions {
  display: flex;
  opacity: 0;
  transition: opacity 0.15s;
}
.card:hover .card-actions,
.card:focus-within .card-actions {
  opacity: 1;
}
</style>
