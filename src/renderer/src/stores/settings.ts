import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { AppSettings, RuntimeInfo } from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { getApi, plain, unwrap } from '@renderer/api'

export const useSettingsStore = defineStore('settings', () => {
  const settings = ref<AppSettings>({ ...DEFAULT_SETTINGS })
  const runtime = ref<RuntimeInfo | null>(null)

  function hydrate(next: AppSettings, info: RuntimeInfo): void {
    settings.value = next
    runtime.value = info
  }

  /** 修改设置：主进程校验、保存并执行副作用（置顶、窗口尺寸、开机启动），然后广播给所有窗口 */
  async function update(patch: Partial<AppSettings>): Promise<void> {
    settings.value = await unwrap(getApi().updateSettings(plain(patch)))
  }

  async function reset(): Promise<void> {
    settings.value = await unwrap(getApi().resetSettings())
  }

  return { settings, runtime, hydrate, update, reset }
})
