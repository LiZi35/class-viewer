import { createApp, h } from 'vue'
import { createPinia } from 'pinia'
import './styles/tokens.css'
import './styles/whiteboard.css'
import HomeworkWhiteboardView from './views/HomeworkWhiteboardView.vue'
import { connectAppState } from './stores/sync'
import { useTheme } from './composables/useTheme'

const app = createApp({
  setup() {
    useTheme()
    return () => h(HomeworkWhiteboardView)
  }
})
app.use(createPinia())

// 先同步主进程状态再挂载，避免首帧显示默认空白数据
connectAppState()
  .catch((error) => console.error('[whiteboard] 初始化状态失败', error))
  .finally(() => app.mount('#app'))
