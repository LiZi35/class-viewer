<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { WEEKDAYS, WEEKDAY_LABELS, type Lesson, type Weekday } from '@shared/types'
import { describeConflicts } from '@shared/conflicts'
import { useScheduleStore } from '@renderer/stores/schedule'
import { useCurrentLesson } from '@renderer/composables/useCurrentLesson'
import { useLessonEditor } from '@renderer/composables/useLessonEditor'
import { timeToMinutes } from '@shared/time'

const store = useScheduleStore()
const { status } = useCurrentLesson()
const editor = useLessonEditor()

const filter = ref<Weekday | 0>(0)
const filterOptions = [
  { label: '全部', value: 0 },
  ...WEEKDAYS.map((d) => ({ label: WEEKDAY_LABELS[d], value: d }))
]

const rows = computed(() =>
  store.lessons
    .filter((l) => filter.value === 0 || l.weekday === filter.value)
    .slice()
    .sort((a, b) => a.weekday - b.weekday || timeToMinutes(a.start) - timeToMinutes(b.start))
)

const rowClass = ({ row }: { row: Lesson }): string =>
  status.value.current?.lesson.id === row.id ? 'is-current-row' : ''

async function remove(lesson: Lesson): Promise<void> {
  try {
    await store.deleteLesson(lesson.id)
    ElMessage.success(`已删除「${lesson.name}」`)
  } catch (error) {
    ElMessage.error((error as Error).message)
  }
}
</script>

<template>
  <div class="list">
    <el-alert
      v-if="store.conflicts.length"
      type="warning"
      show-icon
      :closable="false"
      :title="`发现 ${store.conflicts.length} 处时间冲突，请调整标记为“冲突”的课程`"
      :description="describeConflicts(store.conflicts, 5)"
    />
    <div class="toolbar">
      <el-segmented v-model="filter" :options="filterOptions" />
      <span class="total">共 {{ rows.length }} 节</span>
    </div>
    <el-table
      :data="rows"
      :row-class-name="rowClass"
      height="100%"
      empty-text="没有课程，点击右上角“添加课程”"
    >
      <el-table-column label="星期" width="80">
        <template #default="{ row }">{{ WEEKDAY_LABELS[row.weekday as Weekday] }}</template>
      </el-table-column>
      <el-table-column label="时间" width="130">
        <template #default="{ row }"
          ><span class="digits">{{ row.start }}–{{ row.end }}</span></template
        >
      </el-table-column>
      <el-table-column label="课程" min-width="150">
        <template #default="{ row }">
          <span class="name">
            <i class="dot" :style="{ background: row.color }" />{{ row.name }}
            <el-tag v-if="status.current?.lesson.id === row.id" size="small" round>进行中</el-tag>
            <el-tag v-if="store.conflictIds.has(row.id)" size="small" type="warning" round
              >冲突</el-tag
            >
          </span>
        </template>
      </el-table-column>
      <el-table-column prop="teacher" label="教师" width="110" />
      <el-table-column prop="room" label="教室" width="130" />
      <el-table-column prop="note" label="备注" min-width="140" show-overflow-tooltip />
      <el-table-column label="操作" width="130" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="editor.openEdit(row)">编辑</el-button>
          <el-popconfirm
            :title="`删除「${row.name}」？`"
            confirm-button-text="删除"
            cancel-button-text="取消"
            confirm-button-type="danger"
            @confirm="remove(row)"
          >
            <template #reference>
              <el-button link type="danger">删除</el-button>
            </template>
          </el-popconfirm>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<style scoped>
.list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
}
.toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
}
.total {
  margin-left: auto;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.list :deep(.el-table) {
  flex: 1;
  border-radius: 8px;
}
.list :deep(.is-current-row) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
}
.name {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
}
.dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
}
</style>
