/**
 * 全局快捷键。被其他程序占用时 register 返回 false，状态会显示在设置页中。
 */
import { globalShortcut } from 'electron'

export interface ShortcutStatus {
  accelerator: string
  description: string
  registered: boolean
}

export function registerShortcuts(
  actions: Array<{ accelerator: string; description: string; run: () => void }>
): ShortcutStatus[] {
  return actions.map(({ accelerator, description, run }) => {
    let registered = false
    try {
      registered = globalShortcut.register(accelerator, run)
    } catch (error) {
      console.warn(`[shortcut] 注册 ${accelerator} 失败`, error)
    }
    if (!registered) console.warn(`[shortcut] ${accelerator} 已被占用或不受支持`)
    return { accelerator, description, registered }
  })
}

export function unregisterShortcuts(): void {
  globalShortcut.unregisterAll()
}
