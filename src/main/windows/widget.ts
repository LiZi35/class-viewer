/**
 * 顶部常驻挂件窗口：无边框、透明、置顶、不在任务栏显示。
 * 作业白板已改为独立的右半屏窗口，挂件本身始终只保持卡片高度与宽度。
 *
 * 拖动通过 CSS `-webkit-app-region: drag` 由系统原生实现，本模块负责位置持久化与多显示器适配。
 */
import { BrowserWindow, screen } from 'electron'
import type { WidgetSize } from '../../shared/types'
import type { AppStore } from '../services/store'
import { hardenWebContents, loadRendererPage, secureWebPreferences } from './common'
import { isNativeWayland } from '../services/platform'
import {
  WIDGET_SIZES,
  defaultPosition,
  resizeKeepingCenter,
  resolveWidgetPosition,
  type DisplayLike,
  type Rect,
  type Size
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
  /** 挂件卡片在屏幕上的矩形；拖动与位置持久化都以它为准 */
  private bar: Rect

  constructor(
    private readonly store: AppStore,
    options: { showInTaskbar: boolean }
  ) {
    const settings = store.getSettings()
    const size = WIDGET_SIZES[settings.widgetSize]
    const { displays, primary } = displaySnapshot()
    const pos = resolveWidgetPosition(store.getWidgetPosition(), size, displays, primary)
    this.bar = { ...pos, ...size }

    this.win = new BrowserWindow({
      ...this.bar,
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
    this.win.on('move', () => {
      this.syncBarFromWindow()
      this.scheduleSavePosition()
    })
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
        this.hide()
      }
    })

    void loadRendererPage(this.win, 'widget')
  }

  get isVisible(): boolean {
    return this.win.isVisible()
  }

  /** 挂件卡片矩形：白板窗口选屏与右半屏定位都以此为准 */
  get barBounds(): Rect {
    return { ...this.bar }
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
    this.clearTimers()
    if (!this.win.isDestroyed()) this.win.destroy()
  }

  /* ------------------------------ 尺寸与位置 ------------------------------ */

  applyAlwaysOnTop(enabled: boolean): void {
    // 'screen-saver' 层级可以显示在全屏放映的课件之上
    this.win.setAlwaysOnTop(enabled, 'screen-saver')
    if (process.platform === 'darwin') {
      this.win.setVisibleOnAllWorkspaces(enabled, { visibleOnFullScreen: enabled })
    }
  }

  applySize(size: WidgetSize): void {
    const next = WIDGET_SIZES[size]
    const pos = resizeKeepingCenter(this.bar, next)
    const { displays, primary } = displaySnapshot()
    const resolved = resolveWidgetPosition(pos, next, displays, primary)
    this.bar = { ...resolved, ...next }
    this.setBoundsSilently(this.bar)
    this.store.setWidgetPosition(resolved)
  }

  /** 显示器插拔、分辨率或缩放变化后，把挂件拉回可见区域 */
  ensureOnScreen(): void {
    const size = this.barSize
    const { displays, primary } = displaySnapshot()
    const pos = resolveWidgetPosition(this.bar, size, displays, primary)
    const moved = pos.x !== this.bar.x || pos.y !== this.bar.y
    const resized = this.bar.width !== size.width || this.bar.height !== size.height
    if (!moved && !resized) return
    this.bar = { ...pos, ...size }
    this.setBoundsSilently(this.bar)
  }

  resetPosition(): void {
    const size = this.barSize
    const pos = defaultPosition(screen.getPrimaryDisplay(), size)
    this.bar = { ...pos, ...size }
    this.setBoundsSilently(this.bar)
    this.store.setWidgetPosition(null)
    this.show()
  }

  private get barSize(): Size {
    return WIDGET_SIZES[this.store.getSettings().widgetSize]
  }

  private syncBarFromWindow(): void {
    const bounds = this.win.getBounds()
    const size = this.barSize
    this.bar = { x: bounds.x, y: bounds.y, width: size.width, height: size.height }
  }

  private setBoundsSilently(bounds: Rect): void {
    this.suppressSave = true
    this.win.setBounds(bounds)
    // move 事件可能异步派发，稍后再恢复保存
    setTimeout(() => (this.suppressSave = false), 600)
  }

  private clearTimers(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
  }

  private scheduleSavePosition(): void {
    // 原生 Wayland 下读取到的窗口坐标没有意义（恒为 0,0），不保存
    if (this.suppressSave || isNativeWayland()) return
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      if (this.win.isDestroyed()) return
      this.store.setWidgetPosition({ x: this.bar.x, y: this.bar.y })
    }, 400)
  }
}
