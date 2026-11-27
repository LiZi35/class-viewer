<script setup lang="ts">
/**
 * 时间表：编辑每一天共用的节次。课程表以这里的时间为基础，
 * 修改节次时间后，已经排好的课程会自动跟随。
 */
import { computed, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus } from '@element-plus/icons-vue'
import type { TimeSlot } from '@shared/types'
import { DEFAULT_PERIODS } from '@shared/defaults'
import { timeToMinutes } from '@shared/time'
import { useScheduleStore } from '@renderer/stores/schedule'
import TimeSlotDialog from '@renderer/components/schedule/TimeSlotDialog.vue'

const store = useScheduleStore()
const dialogVisible = ref(false)
const editing = ref<TimeSlot | null>(null)

const slots = computed(() =>
  [...store.timeSlots].sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start))
)
const totalMinutes = computed(() =>
  slots.value.reduce((sum, slot) => sum + timeToMinutes(slot.end) - timeToMinutes(slot.start), 0)
)

function openCreate(): void {
  editing.value = null
  dialogVisible.value = true
}

function openEdit(slot: TimeSlot): void {
  editing.value = slot
  dialogVisible.value = true
}

async function remove(slot: TimeSlot): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `删除节次「${slot.name}」（${slot.start}–${slot.end}）？`,
      '删除节次',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  try {
    await store.deleteTimeSlot(slot.id)
    ElMessage.success('节次已删除')
  } catch (error) {
    ElMessage.error((error as Error).message)
  }
}

async function fillDefaults(): Promise<void> {
  try {
    await ElMessageBox.confirm('将按照常用中小学作息创建时间表节次。', '使用常用作息', {
      confirmButtonText: '创建',
      cancelButtonText: '取消'
    })
  } catch {
    return
  }
  try {
    for (const [index, period] of DEFAULT_PERIODS.entries()) {
      await store.saveTimeSlot({
        name: `第 ${index + 1} 节`,
        start: period.start,
        end: period.end
      })
    }
    ElMessage.success('已创建常用作息')
  } catch (error) {
    ElMessage.error((error as Error).message)
  }
}
</script>

<template>
  <div class="slots">
    <div class="toolbar">
      <div class="intro">
        <h3>时间表</h3>
        <p>定义每天共用的节次和时间。课程表上的每一格都对应这里的一个节次。</p>
      </div>
      <div class="actions">
        <el-button v-if="!slots.length" @click="fillDefaults">使用常用作息</el-button>
        <el-button type="primary" :icon="Plus" @click="openCreate">添加节次</el-button>
      </div>
    </div>

    <el-alert type="info" :closable="false" show-icon>
      <template #title>
        共 {{ slots.length }} 个节次，在校
        {{ totalMinutes }} 分钟。节次时间会直接决定课程表与挂件上的作息。
      </template>
    </el-alert>

    <el-table :data="slots" height="100%" empty-text="还没有节次，点击右上角“添加节次”">
      <el-table-column label="节次" min-width="150">
        <template #default="{ row }">
          <span class="slot-name">{{ row.name }}</span>
        </template>
      </el-table-column>
      <el-table-column label="时间" width="170">
        <template #default="{ row }">
          <span class="digits">{{ row.start }}–{{ row.end }}</span>
        </template>
      </el-table-column>
      <el-table-column label="课程表使用" width="120">
        <template #default="{ row }">
          <span class="usage">{{ store.usedSlotCounts.get(row.id) ?? 0 }} 节</span>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="150" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
          <el-button link type="danger" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <TimeSlotDialog v-model="dialogVisible" :time-slot="editing" />
  </div>
</template>

<style scoped>
.slots {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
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
.slots :deep(.el-table) {
  flex: 1;
  border-radius: 8px;
}
.slot-name {
  margin-right: 8px;
  font-weight: 600;
}
.digits {
  font-family: var(--font-digits);
  font-variant-numeric: tabular-nums;
}
.usage {
  color: var(--el-text-color-secondary);
}
</style>
