/**
 * 作业白板窗口：独立、可调整大小，默认置顶，便于投影或张贴作业。
 * 同一时间只保留一个窗口；关闭后再次打开会重新创建。
 */
import { BrowserWindow, screen } from 'electron'
import { IPC } from '../../shared/ipc'
import type { ThemeMode } from '../../shared/types'
import { hardenWebContents, loadRendererPage, secureWebPreferences } from './common'

const BACKGROUND: Record<ThemeMode, string> = { dark: '#141518', light: '#f5f6f3' }

export class WhiteboardWindow {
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

  get isVisible(): boolean {
    return Boolean(this.browserWindow?.isVisible())
  }

  open(courseId?: string | null): void {
    const existing = this.browserWindow
    if (existing) {
      if (existing.isMinimized()) existing.restore()
      existing.show()
      existing.focus()
      if (courseId !== undefined) {
        existing.webContents.send(IPC.whiteboardSelectBoard, courseId)
      }
      return
    }

    const { workArea } = screen.getPrimaryDisplay()
    const width = Math.min(1180, Math.max(820, Math.round(workArea.width * 0.78)))
    const height = Math.min(820, Math.max(560, Math.round(workArea.height * 0.8)))
    const win = new BrowserWindow({
      width,
      height,
      minWidth: 780,
      minHeight: 520,
      title: '作业白板',
      show: false,
      autoHideMenuBar: true,
      backgroundColor: BACKGROUND[this.getTheme()],
      ...(this.icon ? { icon: this.icon } : {}),
      webPreferences: secureWebPreferences({ backgroundThrottling: false })
    })
    this.win = win
    hardenWebContents(win)
    win.center()
    // 教室场景中白板通常需要盖在课件之上；窗口仍可正常关闭
    win.setAlwaysOnTop(true, 'screen-saver')
    win.once('ready-to-show', () => {
      win.show()
      win.focus()
    })
    win.on('closed', () => {
      if (this.win === win) this.win = null
    })
    void loadRendererPage(
      win,
      'whiteboard',
      courseId === undefined ? {} : { board: courseId ?? 'general' }
    )
  }

  toggle(): void {
    if (this.isVisible) this.browserWindow?.close()
    else this.open()
  }

  applyTheme(theme: ThemeMode): void {
    this.browserWindow?.setBackgroundColor(BACKGROUND[theme])
  }

  destroy(): void {
    this.browserWindow?.destroy()
    this.win = null
  }
}
