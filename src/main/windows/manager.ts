/**
 * 课程管理 / 设置窗口：普通带边框窗口，单实例，按需创建。
 */
import { BrowserWindow } from 'electron'
import { IPC, type ManagerTab } from '../../shared/ipc'
import type { ThemeMode } from '../../shared/types'
import { hardenWebContents, loadRendererPage, secureWebPreferences } from './common'

const BACKGROUND: Record<ThemeMode, string> = { dark: '#141518', light: '#f5f6f8' }

export class ManagerWindow {
  private win: BrowserWindow | null = null

  constructor(
    private readonly getTheme: () => ThemeMode,
    private readonly icon?: string
  ) {}

  get webContents(): Electron.WebContents | null {
    return this.win && !this.win.isDestroyed() ? this.win.webContents : null
  }

  get browserWindow(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() ? this.win : null
  }

  open(tab: ManagerTab = 'week'): void {
    const existing = this.browserWindow
    if (existing) {
      if (existing.isMinimized()) existing.restore()
      existing.show()
      existing.focus()
      existing.webContents.send(IPC.managerNavigate, tab)
      return
    }

    const win = new BrowserWindow({
      width: 1180,
      height: 780,
      minWidth: 980,
      minHeight: 620,
      title: 'class-viewer',
      show: false,
      autoHideMenuBar: true,
      backgroundColor: BACKGROUND[this.getTheme()],
      ...(this.icon ? { icon: this.icon } : {}),
      webPreferences: secureWebPreferences()
    })
    this.win = win
    hardenWebContents(win)
    win.once('ready-to-show', () => {
      win.show()
      win.focus()
    })
    win.on('closed', () => {
      if (this.win === win) this.win = null
    })
    void loadRendererPage(win, 'manager', { tab })
  }

  applyTheme(theme: ThemeMode): void {
    this.browserWindow?.setBackgroundColor(BACKGROUND[theme])
  }

  destroy(): void {
    this.browserWindow?.destroy()
    this.win = null
  }
}
