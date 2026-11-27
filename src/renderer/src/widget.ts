import { createApp, h } from 'vue'
import { createPinia } from 'pinia'
import './styles/tokens.css'
import './styles/widget.css'
import WidgetView from './views/WidgetView.vue'
import { connectAppState } from './stores/sync'
import { useTheme } from './composables/useTheme'

const app = createApp({
  setup() {
    useTheme()
    return () => h(WidgetView)
  }
})
app.use(createPinia())

// 先同步主进程状态再挂载，避免首帧显示默认数据
connectAppState()
  .catch((error) => console.error('[widget] 初始化状态失败', error))
  .finally(() => app.mount('#app'))
