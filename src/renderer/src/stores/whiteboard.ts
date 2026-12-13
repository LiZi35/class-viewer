/**
 * 手写白板状态。和课程数据一样，权威副本在主进程；
 * 抽屉与管理窗口任一处修改后都会通过状态广播同步到另一处。
 *
 * 正在书写时（beginEdit ~ endEdit）忽略广播，避免主进程保存回来的副本
 * 把尚未完成的一笔截断：绘制过程中笔画对象必须保持稳定。
 */
import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { WhiteboardData } from '@shared/types'
import { createEmptyWhiteboard } from '@shared/whiteboard'
import { getApi, plain, unwrap } from '@renderer/api'

export const useWhiteboardStore = defineStore('whiteboard', () => {
  const data = ref<WhiteboardData>(createEmptyWhiteboard())
  const saving = ref(false)
  const savedAt = ref<string | null>(null)
  /** 正在绘制 / 擦除，期间不接受主进程广播的白板副本 */
  const editing = ref(false)

  function hydrate(next: WhiteboardData): void {
    if (editing.value) return
    data.value = next
    savedAt.value = next.updatedAt ?? null
  }

  function beginEdit(): void {
    editing.value = true
  }

  function endEdit(): void {
    editing.value = false
  }

  async function save(next: WhiteboardData = data.value): Promise<void> {
    saving.value = true
    try {
      const saved = await unwrap(getApi().saveWhiteboard(plain(next)))
      savedAt.value = saved.updatedAt
      // 保存期间又开始书写时，不能用服务端副本覆盖尚未完成的一笔
      if (!editing.value) data.value = saved
    } finally {
      saving.value = false
    }
  }

  return { data, saving, savedAt, editing, hydrate, beginEdit, endEdit, save }
})
