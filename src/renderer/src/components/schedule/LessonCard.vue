<script setup lang="ts">
import { WarningFilled } from '@element-plus/icons-vue'
import type { Lesson } from '@shared/types'

defineProps<{
  lesson: Lesson
  /** 正在进行时的进度（0 ~ 1），非当前课程为 null */
  progress: number | null
  conflict: boolean
}>()
defineEmits<{ edit: [Lesson] }>()
</script>

<template>
  <button
    type="button"
    class="card"
    :class="{ 'is-current': progress !== null, 'is-conflict': conflict }"
    :style="{ '--accent': lesson.color }"
    :title="lesson.note || undefined"
    @click="$emit('edit', lesson)"
  >
    <span class="card-time digits">{{ lesson.start }}–{{ lesson.end }}</span>
    <span class="card-name">{{ lesson.name }}</span>
    <span v-if="lesson.teacher || lesson.room" class="card-meta">
      <span v-if="lesson.teacher">{{ lesson.teacher }}</span>
      <span v-if="lesson.room">{{ lesson.room }}</span>
    </span>
    <span v-if="lesson.note" class="card-note">{{ lesson.note }}</span>
    <span v-if="progress !== null" class="card-live">
      <span>正在上课</span>
      <span class="card-track"
        ><span class="card-fill" :style="{ transform: `scaleX(${progress})` }"
      /></span>
    </span>
    <span v-if="conflict" class="card-warn" title="与同一天的其他课程时间重叠">
      <WarningFilled />
    </span>
  </button>
</template>

<style scoped>
.card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 8px 10px 8px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--panel-bg);
  color: var(--el-text-color-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
  overflow: hidden;
}
.card::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 4px;
  background: var(--accent);
}
.card:hover {
  border-color: var(--accent);
}
.card:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
}
.card.is-current {
  border-color: var(--accent);
  box-shadow: 0 0 0 1px var(--accent);
  background: color-mix(in srgb, var(--accent) 9%, var(--panel-bg));
}
.card.is-conflict {
  border-color: var(--bell);
  border-style: dashed;
}
.card-time {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.card-name {
  font-size: 15px;
  font-weight: 600;
  line-height: 1.3;
  word-break: break-all;
}
.card-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0 8px;
  font-size: 12px;
  color: var(--el-text-color-regular);
}
.card-note {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.card-live {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--accent);
}
.card-track {
  flex: 1;
  height: 4px;
  border-radius: 2px;
  background: var(--el-fill-color);
  overflow: hidden;
}
.card-fill {
  display: block;
  height: 100%;
  transform-origin: left;
  background: var(--accent);
}
.card-warn {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 14px;
  color: var(--bell);
}
</style>
