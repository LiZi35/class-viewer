<script setup lang="ts">
/**
 * 科目页面选择列表：默认收起，由白板底部的“科目 / 页码”按钮打开。
 * 轻灰底、单行信息，保持和参考图底部面板一致的克制风格。
 */
import { Plus } from '@element-plus/icons-vue'
import type { HomeworkPage } from '@renderer/composables/useHomeworkBoards'

defineProps<{
  pages: HomeworkPage[]
  activeKey: string
}>()

const emit = defineEmits<{
  select: [key: string]
  manage: []
}>()

function initial(name: string): string {
  return name.trim().slice(0, 1) || '白'
}

function pageMeta(page: HomeworkPage): string {
  if (page.orphan) {
    return page.board?.strokes.length ? `残留页 · ${page.board.strokes.length} 笔` : '课程已删除'
  }
  const strokes = page.board?.strokes.length ?? 0
  if (strokes === 0) return page.board?.ocrText ? '仅文字' : '空白页面'
  return `${strokes} 笔${page.board?.ocrText ? ' · 有文字' : ''}`
}
</script>

<template>
  <nav class="homework-page-rail" aria-label="科目白板">
    <header class="rail-head">
      <strong class="rail-title">选择科目</strong>
      <span class="rail-count digits">{{ pages.length }}</span>
    </header>

    <div class="rail-list">
      <button
        v-for="page in pages"
        :key="page.key"
        type="button"
        class="page-item"
        :class="{ active: page.key === activeKey, orphan: page.orphan }"
        :title="page.orphan ? `${page.name}（课程已删除）` : page.name"
        :aria-current="page.key === activeKey ? 'page' : undefined"
        @click="emit('select', page.key)"
      >
        <span class="page-icon" aria-hidden="true">{{ initial(page.name) }}</span>
        <span class="page-copy">
          <span class="page-name">{{ page.name }}</span>
          <span class="page-meta">{{ pageMeta(page) }}</span>
        </span>
        <span v-if="page.board?.ocrText" class="page-flag" title="这一页有识别出的文字">字</span>
      </button>
    </div>

    <footer class="rail-foot">
      <button type="button" class="page-add" title="在课程编辑中添加科目" @click="emit('manage')">
        <Plus />
        <span>管理科目</span>
      </button>
    </footer>
  </nav>
</template>

<style scoped>
.homework-page-rail {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  color: #333333;
}
.rail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: none;
  gap: 8px;
  padding: 2px 4px 7px;
}
.rail-title {
  color: #555555;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.03em;
}
.rail-count {
  color: #888888;
  font-size: 10.5px;
}
.rail-list {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  padding-right: 2px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: rgba(0, 0, 0, 0.22) transparent;
}
.page-item {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  width: 100%;
  min-height: 42px;
  padding: 4px 8px;
  border: none;
  border-radius: 2px;
  background: transparent;
  color: #333333;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s ease;
}
.page-item:hover {
  background: rgba(0, 0, 0, 0.07);
}
.page-item.active {
  background: #0b7658;
  color: #ffffff;
}
.page-item.orphan {
  opacity: 0.72;
}
.page-item:focus-visible,
.page-add:focus-visible {
  outline: 2px solid #0b7658;
  outline-offset: -2px;
}
.page-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 1px;
  background: rgba(0, 0, 0, 0.08);
  color: #555555;
  font-size: 12px;
  font-weight: 700;
}
.page-item.active .page-icon {
  background: rgba(255, 255, 255, 0.16);
  color: #ffffff;
}
.page-copy {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  line-height: 1.2;
}
.page-name {
  overflow: hidden;
  font-size: 13px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.page-meta {
  margin-top: 3px;
  overflow: hidden;
  color: #777777;
  font-size: 10.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.page-item.active .page-meta {
  color: rgba(255, 255, 255, 0.72);
}
.page-flag {
  flex: none;
  padding: 2px 4px;
  border-radius: 1px;
  background: rgba(0, 0, 0, 0.07);
  color: #666666;
  font-size: 10px;
  line-height: 1;
}
.page-item.active .page-flag {
  background: rgba(255, 255, 255, 0.16);
  color: #ffffff;
}
.rail-foot {
  flex: none;
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid rgba(0, 0, 0, 0.1);
}
.page-add {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  width: 100%;
  height: 30px;
  padding: 0;
  border: none;
  background: transparent;
  color: #444444;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.page-add svg {
  width: 13px;
  height: 13px;
}
.page-add:hover {
  color: #0b7658;
}
</style>
