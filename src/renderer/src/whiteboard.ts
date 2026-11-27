import { createApp, h } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn.mjs'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import './styles/tokens.css'
import './styles/manager.css'
import WhiteboardView from './views/WhiteboardView.vue'
import { connectAppState } from './stores/sync'
import { useTheme } from './composables/useTheme'

const app = createApp({
  setup() {
    useTheme()
    return () => h(WhiteboardView, { standalone: true })
  }
})
app.use(createPinia())
app.use(ElementPlus, { locale: zhCn })

connectAppState()
  .catch((error) => console.error('[whiteboard] 初始化状态失败', error))
  .finally(() => app.mount('#app'))
