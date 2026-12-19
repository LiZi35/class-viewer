import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue'

const shared = resolve('src/shared')

export default defineConfig({
  main: {
    build: {
      // electron-store 为纯 ESM 包，主进程输出为 CJS，因此将其打包进产物而不是 require
      externalizeDeps: { exclude: ['electron-store'] }
    }
  },
  preload: {},
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': shared
      }
    },
    plugins: [vue()],
    build: {
      rolldownOptions: {
        // 三个独立窗口：顶部挂件、课程管理、右半屏桌面白板
        input: {
          widget: resolve('src/renderer/widget.html'),
          manager: resolve('src/renderer/manager.html'),
          whiteboard: resolve('src/renderer/whiteboard.html')
        }
      }
    }
  }
})
