<script setup lang="ts">
/**
 * 个性化设置：每项修改立即提交给主进程保存并生效。
 */
import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { AppSettings } from '@shared/types'
import { useSettingsStore } from '@renderer/stores/settings'
import { useScheduleStore } from '@renderer/stores/schedule'
import { useCurrentLesson } from '@renderer/composables/useCurrentLesson'

const store = useSettingsStore()
const schedule = useScheduleStore()
const { settings, runtime } = storeToRefs(store)
const { teachingWeek } = useCurrentLesson()

async function set<K extends keyof AppSettings>(key: K, value: AppSettings[K]): Promise<void> {
  try {
    await store.update({ [key]: value } as Partial<AppSettings>)
  } catch (error) {
    ElMessage.error((error as Error).message)
  }
}

// 透明度滑块拖动时只更新本地显示，松手后再保存
const opacity = ref(Math.round(settings.value.opacity * 100))
watch(
  () => settings.value.opacity,
  (v) => (opacity.value = Math.round(v * 100))
)

const themeOptions = [
  { label: '深色', value: 'dark' },
  { label: '浅色', value: 'light' }
]
const sizeOptions = [
  { label: '紧凑', value: 'compact' },
  { label: '标准', value: 'standard' },
  { label: '大', value: 'large' }
]

const contentToggles: Array<{ key: keyof AppSettings; label: string }> = [
  { key: 'showTeacher', label: '显示教师名称' },
  { key: 'showNextLesson', label: '显示下一节课程' },
  { key: 'showCountdown', label: '显示倒计时' }
]

const semesterStart = computed({
  get: () => schedule.semesterStart,
  set: (value: string | null) => {
    schedule.setSemesterStart(value || null).catch((e: Error) => ElMessage.error(e.message))
  }
})

async function resetAll(): Promise<void> {
  try {
    await ElMessageBox.confirm('所有个性化设置将恢复为默认值，课程数据不受影响。', '恢复默认设置', {
      confirmButtonText: '恢复默认',
      cancelButtonText: '取消',
      type: 'warning'
    })
  } catch {
    return
  }
  try {
    await store.reset()
    ElMessage.success('已恢复默认设置')
  } catch (error) {
    ElMessage.error((error as Error).message)
  }
}
</script>

<template>
  <el-scrollbar>
    <div class="settings">
      <section class="group">
        <h3>挂件外观</h3>
        <el-alert
          v-if="runtime && !runtime.windowPositioning.supported"
          class="platform-alert"
          type="info"
          :closable="false"
          show-icon
          :title="runtime.windowPositioning.reason ?? ''"
        />
        <el-form label-width="132px" label-position="left">
          <el-form-item label="始终置顶">
            <el-switch
              :model-value="settings.alwaysOnTop"
              @change="set('alwaysOnTop', $event as boolean)"
            />
            <span class="hint">开启后挂件会显示在其他窗口和全屏放映的课件之上</span>
          </el-form-item>
          <el-form-item label="主题">
            <el-segmented
              :model-value="settings.theme"
              :options="themeOptions"
              @change="set('theme', $event as AppSettings['theme'])"
            />
          </el-form-item>
          <el-form-item label="挂件尺寸">
            <el-segmented
              :model-value="settings.widgetSize"
              :options="sizeOptions"
              @change="set('widgetSize', $event as AppSettings['widgetSize'])"
            />
            <span class="hint">教室后排看不清时可以选择“大”</span>
          </el-form-item>
          <el-form-item label="背景不透明度">
            <el-slider
              v-model="opacity"
              class="slider"
              :min="40"
              :max="100"
              :step="5"
              :format-tooltip="(v: number) => `${v}%`"
              @change="set('opacity', ($event as number) / 100)"
            />
          </el-form-item>
        </el-form>
      </section>

      <section class="group">
        <h3>挂件内容</h3>
        <el-form label-width="132px" label-position="left">
          <el-form-item v-for="t in contentToggles" :key="t.key" :label="t.label">
            <el-switch
              :model-value="settings[t.key] as boolean"
              @change="set(t.key, $event as never)"
            />
          </el-form-item>
        </el-form>
      </section>

      <section class="group">
        <h3>教学周</h3>
        <el-form label-width="132px" label-position="left">
          <el-form-item label="学期开始日期">
            <el-date-picker
              v-model="semesterStart"
              type="date"
              value-format="YYYY-MM-DD"
              placeholder="选择学期第一天"
              clearable
            />
            <span class="hint">
              {{
                schedule.semesterStart
                  ? teachingWeek
                    ? `本周为第 ${teachingWeek} 周`
                    : '学期尚未开始'
                  : '设置后挂件会显示当前教学周'
              }}
            </span>
          </el-form-item>
        </el-form>
      </section>

      <section class="group">
        <h3>系统</h3>
        <el-form label-width="132px" label-position="left">
          <el-form-item label="开机启动">
            <el-switch
              :model-value="settings.autoLaunch"
              :disabled="!runtime?.autoLaunch.supported"
              @change="set('autoLaunch', $event as boolean)"
            />
            <span v-if="runtime?.autoLaunch.reason" class="hint">{{
              runtime.autoLaunch.reason
            }}</span>
          </el-form-item>
          <el-form-item label="全局快捷键">
            <ul class="shortcuts">
              <li v-for="s in runtime?.shortcuts ?? []" :key="s.accelerator">
                <kbd class="digits">{{ s.accelerator.replace('CommandOrControl', 'Ctrl') }}</kbd>
                <span>{{ s.description }}</span>
                <el-tag v-if="!s.registered" size="small" type="warning"
                  >被其他程序占用，未生效</el-tag
                >
              </li>
            </ul>
          </el-form-item>
          <el-form-item label="托盘图标">
            <span class="hint plain">
              {{
                runtime?.tray.available
                  ? '已启用。挂件隐藏后可以单击托盘图标恢复。'
                  : '当前系统不支持托盘，挂件会显示在任务栏中作为恢复入口。'
              }}
            </span>
          </el-form-item>
        </el-form>
      </section>

      <div class="reset">
        <el-button @click="resetAll">恢复默认设置</el-button>
      </div>
    </div>
  </el-scrollbar>
</template>

<style scoped>
.settings {
  max-width: 760px;
  padding-bottom: 24px;
}
.group {
  margin-bottom: 14px;
  padding: 14px 20px 2px;
  border-radius: 10px;
  background: var(--panel-bg);
  border: 1px solid var(--el-border-color-lighter);
}
h3 {
  margin: 0 0 12px;
  font-size: 15px;
}
.platform-alert {
  margin-bottom: 12px;
}
.hint {
  margin-left: 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.hint.plain {
  margin-left: 0;
  font-size: 13px;
}
.slider {
  width: 320px;
}
.shortcuts {
  margin: 0;
  padding: 0;
  list-style: none;
}
.shortcuts li {
  display: flex;
  align-items: center;
  gap: 10px;
  line-height: 30px;
}
kbd {
  padding: 1px 6px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  font-size: 12px;
}
.reset {
  display: flex;
  justify-content: flex-end;
}
</style>
