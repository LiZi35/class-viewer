/**
 * 顶部常驻挂件窗口：无边框、透明、置顶、不在任务栏显示。
 * 拖动通过 CSS `-webkit-app-region: drag` 由系统原生实现，本模块负责位置持久化与多显示器适配。
 */
import { BrowserWindow, screen } from 'electron'
import type { AppSettings } from '../../shared/types'
import type { AppStore } from '../services/store'
import { hardenWebContents, loadRendererPage, secureWebPreferences } from './common'
import { isNativeWayland } from '../services/platform'
import {
  WIDGET_SIZES,
  defaultPosition,
  resizeKeepingCenter,
  resolveWidgetPosition,
  type DisplayLike,
  type Point
} from './bounds'

function displaySnapshot(): { displays: DisplayLike[]; primary: DisplayLike } {
  return {
    displays: screen.getAllDisplays().map((d) => ({ id: d.id, workArea: d.workArea })),
    primary: screen.getPrimaryDisplay()
  }
}

export class WidgetWindow {
  readonly win: BrowserWindow
  private saveTimer: NodeJS.Timeout | null = null
  /** 程序自身调整位置时不写回存储，避免把“临时修正”的位置当成用户选择 */
  private suppressSave = false
  private allowClose = false

  constructor(
    private readonly store: AppStore,
    options: { showInTaskbar: boolean }
  ) {
    const settings = store.getSettings()
    const size = WIDGET_SIZES[settings.widgetSize]
    const { displays, primary } = displaySnapshot()
    const pos = resolveWidgetPosition(store.getWidgetPosition(), size, displays, primary)

    this.win = new BrowserWindow({
      ...size,
      ...pos,
      title: 'class-viewer',
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      // 托盘不可用时保留任务栏图标作为恢复入口
      skipTaskbar: !options.showInTaskbar,
      webPreferences: secureWebPreferences({
        // 挂件被遮挡时也要保持计时器精度
        backgroundThrottling: false
      })
    })

    hardenWebContents(this.win)
    this.applyAlwaysOnTop(settings.alwaysOnTop)

    this.win.once('ready-to-show', () => this.win.showInactive())
    this.win.on('move', () => this.scheduleSavePosition())
    // Windows 下点击任务栏等操作可能让置顶窗口失去最上层，失焦时重新声明一次
    this.win.on('blur', () => {
      if (this.store.getSettings().alwaysOnTop && !this.win.isDestroyed()) {
        this.win.setAlwaysOnTop(true, 'screen-saver')
      }
    })
    // 关闭挂件等同于隐藏，真正退出通过托盘菜单
    this.win.on('close', (event) => {
      if (!this.allowClose) {
        event.preventDefault()
        this.win.hide()
      }
    })

    void loadRendererPage(this.win, 'widget')
  }

  get isVisible(): boolean {
    return this.win.isVisible()
  }

  show(): void {
    this.ensureOnScreen()
    this.win.showInactive()
  }

  hide(): void {
    this.win.hide()
  }

  toggle(): void {
    if (this.win.isVisible()) this.hide()
    else this.show()
  }

  /** 允许真正关闭（退出程序时调用） */
  destroy(): void {
    this.allowClose = true
    if (!this.win.isDestroyed()) this.win.destroy()
  }

  applyAlwaysOnTop(enabled: boolean): void {
    // 'screen-saver' 层级可以显示在全屏放映的课件之上
    this.win.setAlwaysOnTop(enabled, 'screen-saver')
    if (process.platform === 'darwin') {
      this.win.setVisibleOnAllWorkspaces(enabled, { visibleOnFullScreen: enabled })
    }
  }

  applySize(size: AppSettings['widgetSize']): void {
    const next = WIDGET_SIZES[size]
    const pos = resizeKeepingCenter(this.win.getBounds(), next)
    const { displays, primary } = displaySnapshot()
    const resolved = resolveWidgetPosition(pos, next, displays, primary)
    this.setBoundsSilently({ ...resolved, ...next })
    this.store.setWidgetPosition(resolved)
  }

  /** 显示器插拔、分辨率或缩放变化后，把挂件拉回可见区域 */
  ensureOnScreen(): void {
    const bounds = this.win.getBounds()
    const { displays, primary } = displaySnapshot()
    const pos = resolveWidgetPosition(bounds, bounds, displays, primary)
    if (pos.x !== bounds.x || pos.y !== bounds.y) {
      this.setBoundsSilently({ ...bounds, ...pos })
    }
  }

  resetPosition(): void {
    const size = WIDGET_SIZES[this.store.getSettings().widgetSize]
    const pos: Point = defaultPosition(screen.getPrimaryDisplay(), size)
    this.setBoundsSilently({ ...pos, ...size })
    this.store.setWidgetPosition(null)
    this.show()
  }

  private setBoundsSilently(bounds: Electron.Rectangle): void {
    this.suppressSave = true
    this.win.setBounds(bounds)
    // move 事件可能异步派发，稍后再恢复保存
    setTimeout(() => (this.suppressSave = false), 600)
  }

  private scheduleSavePosition(): void {
    // 原生 Wayland 下读取到的窗口坐标没有意义（恒为 0,0），不保存
    if (this.suppressSave || isNativeWayland()) return
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      if (this.win.isDestroyed()) return
      const { x, y } = this.win.getBounds()
      this.store.setWidgetPosition({ x, y })
    }, 400)
  }
}
