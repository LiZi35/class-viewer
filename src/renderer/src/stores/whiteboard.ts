/**
 * 手写白板状态。和课程数据一样，权威副本在主进程；
 * 白板窗口 / 管理窗口任一处修改后都会通过状态广播同步到另一处。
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

  function hydrate(next: WhiteboardData): void {
    data.value = next
    savedAt.value = next.updatedAt ?? null
  }

  async function save(next: WhiteboardData = data.value): Promise<void> {
    saving.value = true
    try {
      data.value = await unwrap(getApi().saveWhiteboard(plain(next)))
      savedAt.value = data.value.updatedAt
    } finally {
      saving.value = false
    }
  }

  return { data, saving, savedAt, hydrate, save }
})
