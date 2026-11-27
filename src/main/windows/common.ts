import { join } from 'node:path'
import { shell, type BrowserWindow, type WebPreferences } from 'electron'
import { is } from '@electron-toolkit/utils'

/** 所有窗口共用的安全 webPreferences */
export function secureWebPreferences(extra: WebPreferences = {}): WebPreferences {
  return {
    preload: join(__dirname, '../preload/index.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    spellcheck: false,
    ...extra
  }
}

/** 加载渲染进程页面：开发环境走 Vite dev server，生产环境加载打包后的文件 */
export function loadRendererPage(
  win: BrowserWindow,
  page: 'widget' | 'manager' | 'whiteboard',
  query: Record<string, string> = {}
): Promise<void> {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (is.dev && devUrl) {
    const url = new URL(`${devUrl}/${page}.html`)
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v)
    return win.loadURL(url.toString())
  }
  return win.loadFile(join(__dirname, `../renderer/${page}.html`), { query })
}

/** 禁止页面跳转与新开窗口；外部 http(s) 链接交给系统浏览器 */
export function hardenWebContents(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault()
  })
}
