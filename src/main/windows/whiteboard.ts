/**
 * 桌面作业白板窗口：独立的无边框教学白板，固定停靠在当前屏幕工作区的右半侧。
 * 挂件保持自己的位置和尺寸，不再为白板变形；白板与挂件同属一个应用控制器，
 * 自动保存、OCR、按科目分页与课程自动展示都沿用原来的 IPC 和状态广播。
 */
import { BrowserWindow, screen } from 'electron'
import { computeWhiteboardBounds } from '../../shared/layout'
import { IPC } from '../../shared/ipc'
import type { HomeworkDrawerState, ThemeMode } from '../../shared/types'
import type { Rect } from '../../shared/layout'
import { hardenWebContents, loadRendererPage, secureWebPreferences } from './common'

const BACKGROUND: Record<ThemeMode, string> = { dark: '#343434', light: '#343434' }

const CLOSED_STATE: HomeworkDrawerState = {
  open: false,
  courseId: null,
  auto: false
}

function sameRect(a: Rect, b: Rect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

export class WhiteboardWindow {
  private win: BrowserWindow | null = null
  private board: HomeworkDrawerState = { ...CLOSED_STATE }
  private allowClose = false
  /** 窗口被系统关闭（例如 Alt+F4）时通知控制器刷新托盘等界面 */
  onClosedByUser: (() => void) | null = null

  constructor(
    private readonly getTheme: () => ThemeMode,
    private readonly getAlwaysOnTop: () => boolean,
    private readonly icon?: string
  ) {}

  get webContents(): Electron.WebContents | null {
    return this.win && !this.win.isDestroyed() ? this.win.webContents : null
  }

  get browserWindow(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() ? this.win : null
  }

  get state(): HomeworkDrawerState {
    return { ...this.board }
  }

  get isVisible(): boolean {
    return Boolean(this.browserWindow?.isVisible())
  }

  /**
   * 展开白板并切到指定科目；anchor 是挂件卡片矩形，用于选中挂件所在显示器。
   * 白板已经存在时直接复用，不重复创建窗口，也不重建画布 DOM。
   */
  open(courseId: string | null = null, auto = false, anchor: Rect | null = null): void {
    this.board = { open: true, courseId, auto }
    const existing = this.browserWindow
    if (existing) {
      this.moveToRightHalf(existing, anchor)
      if (existing.isMinimized()) existing.restore()
      existing.show()
      // 课程自动展示不抢当前窗口（课件放映等）的键盘焦点；手动打开才聚焦到白板
      if (!this.board.auto) existing.focus()
      this.sendState()
      return
    }

    const win = new BrowserWindow({
      ...computeWhiteboardBounds(this.workArea(anchor)),
      title: '作业白板',
      show: false,
      frame: false,
      backgroundColor: BACKGROUND[this.getTheme()],
      hasShadow: true,
      resizable: false,
      movable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: false,
      ...(this.icon ? { icon: this.icon } : {}),
      webPreferences: secureWebPreferences({
        // 白板放在课件或其它窗口上方时，书写和保存计时都不应被节流
        backgroundThrottling: false
      })
    })
    this.win = win
    hardenWebContents(win)
    this.applyAlwaysOnTop(this.getAlwaysOnTop())

    win.once('ready-to-show', () => {
      if (!win.isDestroyed() && this.board.open) {
        if (this.board.auto) {
          win.showInactive()
        } else {
          win.show()
          win.focus()
        }
      }
    })
    // 系统关闭（Alt+F4 等）当作隐藏处理，下次打开仍可复用并恢复之前状态
    win.on('close', (event) => {
      if (!this.allowClose) {
        event.preventDefault()
        this.close()
        this.onClosedByUser?.()
      }
    })
    win.on('closed', () => {
      if (this.win === win) this.win = null
    })
    win.webContents.on('did-finish-load', () => {
      if (!win.isDestroyed()) this.sendState()
    })
    void loadRendererPage(win, 'whiteboard')
  }

  close(): void {
    const win = this.browserWindow
    if (!this.board.open) {
      win?.hide()
      return
    }
    this.board = { ...CLOSED_STATE }
    // 先广播收起状态，让挂件按钮与托盘立即恢复；窗口在后台保留以便快速再次打开
    this.sendState()
    win?.hide()
  }

  /** 显示器插拔、分辨率或缩放变化后重新贴到右半屏 */
  ensureOnScreen(anchor: Rect | null): void {
    if (!this.board.open) return
    const win = this.browserWindow
    if (win) this.moveToRightHalf(win, anchor)
  }

  applyAlwaysOnTop(enabled: boolean): void {
    const win = this.browserWindow
    if (!win) return
    // 与挂件保持一致：全屏放映课件时也能在右半屏书写，关闭“始终置顶”后按普通窗口排列
    win.setAlwaysOnTop(enabled, 'screen-saver')
    if (process.platform === 'darwin') {
      win.setVisibleOnAllWorkspaces(enabled, { visibleOnFullScreen: enabled })
    }
  }

  applyTheme(): void {
    this.browserWindow?.setBackgroundColor(BACKGROUND[this.getTheme()])
  }

  /** 允许真正关闭（退出程序时调用） */
  destroy(): void {
    this.allowClose = true
    this.board = { ...CLOSED_STATE }
    this.win?.destroy()
    this.win = null
  }

  private sendState(): void {
    const contents = this.webContents
    if (!contents || contents.isDestroyed()) return
    contents.send(IPC.homeworkDrawerChanged, this.state)
  }

  private workArea(anchor: Rect | null): Rect {
    const display = anchor ? screen.getDisplayMatching(anchor) : screen.getPrimaryDisplay()
    return display.workArea
  }

  private moveToRightHalf(win: BrowserWindow, anchor: Rect | null): void {
    const bounds = computeWhiteboardBounds(this.workArea(anchor))
    if (!sameRect(win.getBounds(), bounds)) win.setBounds(bounds)
  }
}
