import { watchEffect } from 'vue'
import { useSettingsStore } from '@renderer/stores/settings'

/** 把主题与尺寸设置同步到 <html>，供全局 CSS 变量与 Element Plus 暗色模式使用 */
export function useTheme(): void {
  const store = useSettingsStore()
  watchEffect(() => {
    const { theme, widgetSize, opacity } = store.settings
    const root = document.documentElement
    root.classList.toggle('dark', theme === 'dark')
    root.dataset.theme = theme
    root.dataset.size = widgetSize
    root.style.setProperty('--widget-opacity', String(opacity))
  })
}
