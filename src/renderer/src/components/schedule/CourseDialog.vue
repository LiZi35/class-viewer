<script setup lang="ts">
/**
 * 课程定义编辑对话框。这里添加的课程会出现在“课程表”的课程下拉框中。
 */
import { computed, ref, watch } from 'vue'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import type { Course, CourseInput } from '@shared/types'
import { PRESET_COLORS } from '@shared/defaults'
import { LIMITS } from '@shared/validation'
import { useScheduleStore } from '@renderer/stores/schedule'

const props = defineProps<{
  modelValue: boolean
  course?: Course | null
}>()
const emit = defineEmits<{ 'update:modelValue': [boolean] }>()

const store = useScheduleStore()
const formRef = ref<FormInstance>()
const saving = ref(false)
const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
})
const isEdit = computed(() => Boolean(props.course?.id))
const draft = ref<CourseInput>(emptyDraft())

function emptyDraft(): CourseInput {
  return {
    name: '',
    teacher: '',
    room: '',
    color: PRESET_COLORS[0],
    note: '',
    autoExpandWhiteboard: false
  }
}

watch(
  () => [props.modelValue, props.course] as const,
  ([open]) => {
    if (!open) return
    draft.value = props.course ? { ...props.course } : emptyDraft()
    formRef.value?.clearValidate()
  }
)

const rules: FormRules<CourseInput> = {
  name: [
    { required: true, whitespace: true, message: '请填写课程名称', trigger: 'blur' },
    { max: LIMITS.nameMax, message: `不超过 ${LIMITS.nameMax} 个字符`, trigger: 'blur' }
  ],
  teacher: [
    { max: LIMITS.teacherMax, message: `不超过 ${LIMITS.teacherMax} 个字符`, trigger: 'blur' }
  ],
  room: [{ max: LIMITS.roomMax, message: `不超过 ${LIMITS.roomMax} 个字符`, trigger: 'blur' }],
  note: [{ max: LIMITS.noteMax, message: `不超过 ${LIMITS.noteMax} 个字符`, trigger: 'blur' }]
}

async function submit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  saving.value = true
  try {
    await store.saveCourse(draft.value)
    ElMessage.success(isEdit.value ? '课程已更新' : '课程已添加')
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
    :title="isEdit ? '编辑课程' : '添加课程'"
    width="540px"
    :close-on-click-modal="false"
    destroy-on-close
  >
    <el-form
      ref="formRef"
      :model="draft"
      :rules="rules"
      label-width="104px"
      @submit.prevent="submit"
    >
      <el-form-item label="课程名称" prop="name">
        <el-input
          v-model="draft.name"
          :maxlength="LIMITS.nameMax"
          placeholder="例如：数学"
          autofocus
        />
      </el-form-item>
      <el-form-item label="任课教师" prop="teacher">
        <el-input v-model="draft.teacher" :maxlength="LIMITS.teacherMax" placeholder="可选" />
      </el-form-item>
      <el-form-item label="上课教室" prop="room">
        <el-input v-model="draft.room" :maxlength="LIMITS.roomMax" placeholder="可选" />
      </el-form-item>
      <el-form-item label="课程颜色" prop="color">
        <div class="color-row">
          <button
            v-for="color in PRESET_COLORS"
            :key="color"
            type="button"
            class="swatch"
            :class="{ active: draft.color.toLowerCase() === color.toLowerCase() }"
            :style="{ background: color }"
            :aria-label="`使用颜色 ${color}`"
            @click="draft.color = color"
          />
          <el-color-picker v-model="draft.color" :predefine="[...PRESET_COLORS]" size="small" />
        </div>
      </el-form-item>
      <el-form-item label="备注" prop="note">
        <el-input
          v-model="draft.note"
          type="textarea"
          :rows="2"
          :maxlength="LIMITS.noteMax"
          show-word-limit
          placeholder="可选，例如：带实验报告"
        />
      </el-form-item>
      <el-divider content-position="left">白板</el-divider>
      <el-form-item label="自动展开白板">
        <el-switch v-model="draft.autoExpandWhiteboard" />
        <span class="hint">这门课开始时自动在屏幕右半侧展示对应科目的作业白板</span>
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="saving" @click="submit">保存</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.color-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.swatch {
  width: 22px;
  height: 22px;
  padding: 0;
  border: 2px solid transparent;
  border-radius: 50%;
  cursor: pointer;
  outline-offset: 2px;
}
.swatch.active {
  border-color: var(--el-bg-color);
  box-shadow: 0 0 0 2px var(--el-text-color-primary);
}
.hint {
  margin-left: 12px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}
</style>
