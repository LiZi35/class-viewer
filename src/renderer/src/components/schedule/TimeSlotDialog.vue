<script setup lang="ts">
/**
 * 时间表节次编辑对话框。
 * 课程表的所有格子都建立在这里定义的节次上，修改时间后对应课程会自动跟随。
 */
import { computed, ref, watch } from 'vue'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import type { TimeSlot, TimeSlotInput } from '@shared/types'
import { findTimeSlotConflict } from '@shared/structure'
import { timeToMinutes } from '@shared/time'
import { LIMITS } from '@shared/validation'
import { useScheduleStore } from '@renderer/stores/schedule'

const props = defineProps<{
  modelValue: boolean
  timeSlot?: TimeSlot | null
}>()
const emit = defineEmits<{ 'update:modelValue': [boolean] }>()

const store = useScheduleStore()
const formRef = ref<FormInstance>()
const saving = ref(false)
const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
})
const isEdit = computed(() => Boolean(props.timeSlot?.id))
const draft = ref<TimeSlotInput>(emptyDraft())

function emptyDraft(): TimeSlotInput {
  return { name: '', start: '08:00', end: '08:45' }
}

watch(
  () => [props.modelValue, props.timeSlot] as const,
  ([open]) => {
    if (!open) return
    draft.value = props.timeSlot
      ? { ...props.timeSlot }
      : {
          ...emptyDraft(),
          name: `第 ${store.timeSlots.length + 1} 节`
        }
    formRef.value?.clearValidate()
  }
)

const rules: FormRules<TimeSlotInput> = {
  name: [
    { required: true, whitespace: true, message: '请填写节次名称', trigger: 'blur' },
    { max: LIMITS.slotNameMax, message: `不超过 ${LIMITS.slotNameMax} 个字符`, trigger: 'blur' }
  ],
  start: [{ required: true, message: '请选择开始时间', trigger: 'change' }],
  end: [{ required: true, message: '请选择结束时间', trigger: 'change' }]
}

async function submit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  if (timeToMinutes(draft.value.start) >= timeToMinutes(draft.value.end)) {
    ElMessage.error('结束时间必须晚于开始时间')
    return
  }
  const conflict = findTimeSlotConflict(
    { ...draft.value, id: draft.value.id },
    store.timeSlots.filter((slot) => slot.id !== draft.value.id)
  )
  if (conflict) {
    ElMessage.error(`与「${conflict.name} ${conflict.start}-${conflict.end}」时间重叠`)
    return
  }
  saving.value = true
  try {
    await store.saveTimeSlot(draft.value)
    ElMessage.success(isEdit.value ? '节次已更新' : '节次已添加')
    visible.value = false
  } catch (error) {
    ElMessage.error((error as Error).message)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="isEdit ? '编辑节次' : '添加节次'"
    width="600px"
    :close-on-click-modal="false"
    destroy-on-close
  >
    <el-form
      ref="formRef"
      :model="draft"
      :rules="rules"
      label-width="84px"
      @submit.prevent="submit"
    >
      <el-form-item label="节次名称" prop="name">
        <el-input
          v-model="draft.name"
          :maxlength="LIMITS.slotNameMax"
          placeholder="例如：第 1 节、早读、晚自习"
          autofocus
        />
      </el-form-item>
      <div class="time-row">
        <el-form-item label="开始时间" prop="start">
          <el-time-picker
            v-model="draft.start"
            format="HH:mm"
            value-format="HH:mm"
            placeholder="选择开始时间"
            :clearable="false"
          />
        </el-form-item>
        <el-form-item label="结束时间" prop="end">
          <el-time-picker
            v-model="draft.end"
            format="HH:mm"
            value-format="HH:mm"
            placeholder="选择结束时间"
            :clearable="false"
          />
        </el-form-item>
      </div>
      <p class="time-hint">支持直接输入或滚动选择，时间精确到分钟（HH:mm）。</p>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="saving" @click="submit">保存</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.time-row {
  display: flex;
}
.time-row :deep(.el-date-editor.el-input) {
  width: 150px;
}
.time-hint {
  margin: 0 0 0 84px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.5;
}
</style>
