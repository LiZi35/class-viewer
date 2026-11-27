<script setup lang="ts">
/**
 * 新增 / 编辑课程对话框。
 * 前端校验与主进程使用同一套规则（shared/validation），主进程仍会做最终校验。
 */
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox, type FormInstance, type FormRules } from 'element-plus'
import type { LessonInput } from '@shared/types'
import { WEEKDAYS, WEEKDAY_LABELS } from '@shared/types'
import { DEFAULT_PERIODS, PRESET_COLORS } from '@shared/defaults'
import { LIMITS } from '@shared/validation'
import { describeConflicts, findConflictsFor } from '@shared/conflicts'
import { timeToMinutes } from '@shared/time'
import { useScheduleStore } from '@renderer/stores/schedule'
import { useLessonEditor } from '@renderer/composables/useLessonEditor'

const store = useScheduleStore()
const { visible, draft } = useLessonEditor()
const formRef = ref<FormInstance>()
const saving = ref(false)

const isEdit = computed(() => Boolean(draft.value.id))

/** 快速填充：常用作息 + 课表中已经使用过的时间段 */
const periodOptions = computed(() => {
  const map = new Map<string, { start: string; end: string; label: string }>()
  DEFAULT_PERIODS.forEach((p, i) =>
    map.set(`${p.start}-${p.end}`, { ...p, label: `第 ${i + 1} 节  ${p.start}–${p.end}` })
  )
  for (const l of store.lessons) {
    const key = `${l.start}-${l.end}`
    if (!map.has(key)) map.set(key, { start: l.start, end: l.end, label: `${l.start}–${l.end}` })
  }
  return [...map.values()].sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start))
})
const period = ref('')
function applyPeriod(key: string): void {
  const found = periodOptions.value.find((p) => `${p.start}-${p.end}` === key)
  if (!found) return
  draft.value.start = found.start
  draft.value.end = found.end
  void formRef.value?.validateField(['start', 'end'])
}

const rules: FormRules<LessonInput> = {
  name: [
    { required: true, whitespace: true, message: '请填写课程名称', trigger: 'blur' },
    { max: LIMITS.nameMax, message: `不超过 ${LIMITS.nameMax} 个字符`, trigger: 'blur' }
  ],
  teacher: [
    { max: LIMITS.teacherMax, message: `不超过 ${LIMITS.teacherMax} 个字符`, trigger: 'blur' }
  ],
  room: [{ max: LIMITS.roomMax, message: `不超过 ${LIMITS.roomMax} 个字符`, trigger: 'blur' }],
  weekday: [{ required: true, message: '请选择星期', trigger: 'change' }],
  start: [{ required: true, message: '请选择开始时间', trigger: 'change' }],
  end: [
    { required: true, message: '请选择结束时间', trigger: 'change' },
    {
      trigger: 'change',
      validator: (_rule, _value, callback) => {
        const { start, end } = draft.value
        if (!start || !end) return callback()
        if (timeToMinutes(start) >= timeToMinutes(end)) {
          return callback(new Error('结束时间必须晚于开始时间'))
        }
        const conflicts = findConflictsFor(draft.value, store.lessons)
        if (conflicts.length) {
          const self = { ...draft.value, id: draft.value.id ?? '' }
          return callback(
            new Error(
              `时间冲突：${describeConflicts(
                conflicts.map((c) => ({ a: self, b: c })),
                2
              )}`
            )
          )
        }
        callback()
      }
    }
  ],
  note: [{ max: LIMITS.noteMax, message: `不超过 ${LIMITS.noteMax} 个字符`, trigger: 'blur' }]
}

// 修改星期或开始时间后，重新检查冲突
watch(
  () => [draft.value.weekday, draft.value.start],
  () => {
    if (visible.value && draft.value.end) void formRef.value?.validateField('end').catch(() => {})
  }
)

watch(visible, (open) => {
  if (open) {
    period.value = ''
    formRef.value?.clearValidate()
  }
})

async function submit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  saving.value = true
  try {
    await store.saveLesson(draft.value)
    ElMessage.success(isEdit.value ? '课程已更新' : '课程已添加')
    visible.value = false
  } catch (error) {
    ElMessage.error((error as Error).message)
  } finally {
    saving.value = false
  }
}

async function remove(): Promise<void> {
  const id = draft.value.id
  if (!id) return
  try {
    await ElMessageBox.confirm(`删除课程「${draft.value.name}」？此操作无法撤销。`, '删除课程', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
      confirmButtonClass: 'el-button--danger'
    })
  } catch {
    return
  }
  try {
    await store.deleteLesson(id)
    ElMessage.success('课程已删除')
    visible.value = false
  } catch (error) {
    ElMessage.error((error as Error).message)
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="isEdit ? '编辑课程' : '添加课程'"
    width="520px"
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
      <el-form-item label="星期" prop="weekday">
        <el-radio-group v-model="draft.weekday" size="small">
          <el-radio-button v-for="d in WEEKDAYS" :key="d" :value="d">{{
            WEEKDAY_LABELS[d]
          }}</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="快速填充">
        <el-select
          v-model="period"
          placeholder="选择常用的上课时间段"
          clearable
          @change="applyPeriod"
        >
          <el-option
            v-for="p in periodOptions"
            :key="`${p.start}-${p.end}`"
            :label="p.label"
            :value="`${p.start}-${p.end}`"
          />
        </el-select>
      </el-form-item>
      <div class="time-row">
        <el-form-item label="开始时间" prop="start">
          <el-time-select
            v-model="draft.start"
            start="06:00"
            end="22:00"
            step="00:05"
            placeholder="开始"
          />
        </el-form-item>
        <el-form-item label="结束时间" prop="end" label-width="72px">
          <el-time-select
            v-model="draft.end"
            start="06:00"
            end="23:00"
            step="00:05"
            :min-time="draft.start || undefined"
            placeholder="结束"
          />
        </el-form-item>
      </div>
      <el-form-item label="课程颜色" prop="color">
        <div class="color-row">
          <button
            v-for="c in PRESET_COLORS"
            :key="c"
            type="button"
            class="swatch"
            :class="{ active: draft.color.toLowerCase() === c.toLowerCase() }"
            :style="{ background: c }"
            :aria-label="`使用颜色 ${c}`"
            @click="draft.color = c"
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
    </el-form>

    <template #footer>
      <div class="footer">
        <el-button v-if="isEdit" type="danger" text @click="remove">删除课程</el-button>
        <span class="spacer" />
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="submit">保存</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.time-row {
  display: flex;
}
.time-row :deep(.el-select) {
  width: 150px;
}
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
.footer {
  display: flex;
  align-items: center;
}
.spacer {
  flex: 1;
}
</style>
