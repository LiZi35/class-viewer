<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { Download, Upload } from '@element-plus/icons-vue'
import { useScheduleStore } from '@renderer/stores/schedule'
import { useSettingsStore } from '@renderer/stores/settings'

const store = useScheduleStore()
const settings = useSettingsStore()

const example = `{
  "semesterStart": "2026-09-01",
  "timeSlots": [
    { "name": "第 1 节", "start": "08:00", "end": "08:45" }
  ],
  "courses": [
    {
      "name": "数学", "teacher": "李老师", "room": "301 教室",
      "color": "#4F8EF7", "note": "",
      "autoExpandWhiteboard": false
    }
  ],
  "lessons": [
    {
      "name": "数学", "teacher": "李老师", "room": "301 教室",
      "weekday": 1, "start": "08:00", "end": "08:45",
      "color": "#4F8EF7", "note": ""
    }
  ]
}`

async function confirm(message: string, title: string, button: string): Promise<boolean> {
  try {
    await ElMessageBox.confirm(message, title, {
      confirmButtonText: button,
      cancelButtonText: '取消',
      type: 'warning'
    })
    return true
  } catch {
    return false
  }
}

async function exportData(): Promise<void> {
  try {
    const result = await store.exportSchedule()
    if (!result.canceled) ElMessage.success(`已导出 ${result.count} 节课程到 ${result.filePath}`)
  } catch (error) {
    ElMessage.error((error as Error).message)
  }
}

async function importData(): Promise<void> {
  if (
    !(await confirm('导入成功后会替换当前全部课程。建议先导出备份。', '导入课程数据', '选择文件'))
  )
    return
  try {
    const result = await store.importSchedule()
    if (!result.canceled) ElMessage.success(`已导入 ${result.count} 节课程`)
  } catch (error) {
    // 导入失败时主进程不会写入任何数据
    ElMessageBox.alert(`${(error as Error).message}\n\n当前课程数据没有改动。`, '导入失败', {
      type: 'error',
      confirmButtonText: '知道了'
    })
  }
}

async function loadSample(): Promise<void> {
  if (!(await confirm('当前全部课程将被示例课程替换。', '载入示例课程', '载入'))) return
  await store.loadSample().then(
    () => ElMessage.success('已载入示例课程'),
    (e: Error) => ElMessage.error(e.message)
  )
}

async function clearAll(): Promise<void> {
  if (
    !(await confirm(
      '将删除课程表中的全部安排，时间表与课程编辑中的课程会保留。此操作无法撤销。',
      '清空课程表',
      '清空'
    ))
  )
    return
  await store.clearAll().then(
    () => ElMessage.success('已清空课程表'),
    (e: Error) => ElMessage.error(e.message)
  )
}
</script>

<template>
  <el-scrollbar>
    <div class="data">
      <section class="group">
        <h3>备份与迁移</h3>
        <p class="desc">
          课程数据以 JSON 文件导出，包含时间表、课程定义与课程表，可以在其他教室电脑上导入。
          导入前会检查格式、节次重叠与课程时间冲突，有问题时不会改动现有课程。
        </p>
        <div class="actions">
          <el-button type="primary" :icon="Download" @click="exportData">导出课程数据</el-button>
          <el-button :icon="Upload" @click="importData">导入课程数据</el-button>
        </div>
      </section>

      <section class="group">
        <h3>文件格式</h3>
        <p class="desc">
          手工编写时，<code>weekday</code> 取 1（周一）到 7（周日），时间为 24 小时制
          <code>HH:mm</code>，<code>id</code> 与 <code>timeSlots</code> /
          <code>courses</code> 均可省略；省略时会根据课程的起止时间与名称自动匹配。旧版只有
          <code>lessons</code>
          的文件仍然可以直接导入。
        </p>
        <pre class="example digits">{{ example }}</pre>
      </section>

      <section class="group">
        <h3>重置课程</h3>
        <div class="actions">
          <el-button @click="loadSample">载入示例课程</el-button>
          <el-button type="danger" plain @click="clearAll">清空全部课程</el-button>
        </div>
      </section>

      <p v-if="settings.runtime" class="path">
        数据文件：<code>{{ settings.runtime.dataPath }}</code>
        <span class="version">版本 {{ settings.runtime.version }}</span>
      </p>
    </div>
  </el-scrollbar>
</template>

<style scoped>
.data {
  max-width: 760px;
  padding-bottom: 24px;
}
.group {
  margin-bottom: 14px;
  padding: 14px 20px 16px;
  border-radius: 10px;
  background: var(--panel-bg);
  border: 1px solid var(--el-border-color-lighter);
}
h3 {
  margin: 0 0 8px;
  font-size: 15px;
}
.desc {
  margin: 0 0 12px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--el-text-color-regular);
}
.actions {
  display: flex;
  gap: 8px;
}
.example {
  margin: 0;
  padding: 10px 14px;
  border-radius: 8px;
  background: var(--el-fill-color-light);
  font-size: 12px;
  line-height: 1.6;
  overflow-x: auto;
}
.version {
  margin-left: 12px;
}
.path {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  word-break: break-all;
}
code {
  font-size: 12px;
}
</style>
