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
        // 两个独立窗口：顶部挂件（含作业白板抽屉）、课程管理
        input: {
          widget: resolve('src/renderer/widget.html'),
          manager: resolve('src/renderer/manager.html')
        }
      }
    }
  }
})
