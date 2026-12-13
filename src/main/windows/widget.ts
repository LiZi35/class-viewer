/**
 * 顶部常驻挂件窗口：无边框、透明、置顶、不在任务栏显示。
 * 作业白板不再单独开窗口，而是作为“抽屉”从挂件下方展开：窗口临时变高，
 * 抽屉收起后再恢复成挂件高度。拖动、置顶、位置持久化都沿用挂件本身。
 *
 * 拖动通过 CSS `-webkit-app-region: drag` 由系统原生实现，本模块负责位置持久化与多显示器适配。
 */
import { BrowserWindow, screen } from 'electron'
import type { HomeworkDrawerState, WidgetSize } from '../../shared/types'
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
import { barFromWindow, computeDrawerLayout } from '../../shared/layout'
import { IPC } from '../../shared/ipc'

const DRAWER_ANIMATION_MS = 220

function displaySnapshot(): { displays: DisplayLike[]; primary: DisplayLike } {
  return {
    displays: screen.getAllDisplays().map((d) => ({ id: d.id, workArea: d.workArea })),
    primary: screen.getPrimaryDisplay()
  }
}

export class WidgetWindow {
  readonly win: BrowserWindow
  private saveTimer: NodeJS.Timeout | null = null
  private closeTimer: NodeJS.Timeout | null = null
  /** 程序自身调整位置时不写回存储，避免把“临时修正”的位置当成用户选择 */
  private suppressSave = false
  private allowClose = false
  /** 挂件卡片（不含抽屉）在屏幕上的矩形；拖动与位置持久化都以它为准 */
  private bar: Rect
  private drawer: HomeworkDrawerState = {
    open: false,
    courseId: null,
    auto: false,
    placement: 'down'
  }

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

  get homeworkDrawerState(): HomeworkDrawerState {
    return { ...this.drawer }
  }

  show(): void {
    this.ensureOnScreen()
    this.win.showInactive()
  }

  hide(): void {
    this.collapseDrawer(true)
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

  /* ------------------------------ 作业白板抽屉 ------------------------------ */

  /**
   * 展开抽屉。courseId 为 null 时由渲染进程决定展示哪一页（当前课程或通用白板）；
   * auto 表示由课程安排自动展示，课程结束后会自动收起。
   */
  openHomeworkDrawer(courseId: string | null = null, auto = false): void {
    if (!this.win.isVisible()) this.show()
    this.ensureOnScreen()
    if (this.closeTimer) {
      clearTimeout(this.closeTimer)
      this.closeTimer = null
    }
    const wasOpen = this.drawer.open
    this.drawer = { open: true, courseId, auto, placement: this.drawer.placement }
    if (!wasOpen) this.applyDrawerBounds()
    this.sendDrawerState()
  }

  closeHomeworkDrawer(): void {
    if (!this.drawer.open) return
    this.collapseDrawer(false)
  }

  toggleHomeworkDrawer(courseId: string | null = null): void {
    if (this.drawer.open) this.closeHomeworkDrawer()
    else this.openHomeworkDrawer(courseId, false)
  }

  /** 收起抽屉并（可选）立即恢复窗口高度 */
  private collapseDrawer(immediate: boolean): void {
    if (this.closeTimer) {
      clearTimeout(this.closeTimer)
      this.closeTimer = null
    }
    if (this.drawer.open) {
      this.drawer = { open: false, courseId: null, auto: false, placement: this.drawer.placement }
      this.sendDrawerState()
    }
    if (immediate) {
      this.shrinkToBar()
      return
    }
    // 等抽屉滑出动画结束后再缩小窗口，避免内容被瞬间裁掉
    this.closeTimer = setTimeout(() => {
      this.closeTimer = null
      this.shrinkToBar()
    }, DRAWER_ANIMATION_MS)
  }

  private sendDrawerState(): void {
    if (this.win.isDestroyed()) return
    this.win.webContents.send(IPC.homeworkDrawerChanged, this.homeworkDrawerState)
  }

  private applyDrawerBounds(): void {
    const area = screen.getDisplayMatching(this.bar).workArea
    const layout = computeDrawerLayout(this.bar, area)
    this.drawer = { ...this.drawer, placement: layout.placement }
    this.setBoundsSilently(layout.bounds)
    // 展开方向可能因为靠近屏幕边缘而变化，通知渲染进程调整布局
    this.sendDrawerState()
  }

  private shrinkToBar(): void {
    this.drawer = { ...this.drawer, placement: 'down' }
    this.setBoundsSilently({ ...this.bar, width: this.barSize.width, height: this.barSize.height })
  }

  private get barSize(): Size {
    return WIDGET_SIZES[this.store.getSettings().widgetSize]
  }

  /** 窗口被拖动后，按抽屉展开方向反推卡片矩形 */
  private syncBarFromWindow(): void {
    const bounds = this.win.getBounds()
    const size = this.barSize
    this.bar = barFromWindow(bounds, size.height, this.drawer.placement)
    this.bar.width = size.width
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
    if (this.drawer.open) this.applyDrawerBounds()
    else this.setBoundsSilently(this.bar)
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
    // 展开中按新的位置重新计算抽屉高度：挂件靠近屏幕边缘时需要翻到上方
    if (this.drawer.open) this.applyDrawerBounds()
    else this.setBoundsSilently(this.bar)
  }

  resetPosition(): void {
    this.collapseDrawer(true)
    const size = this.barSize
    const pos = defaultPosition(screen.getPrimaryDisplay(), size)
    this.bar = { ...pos, ...size }
    this.setBoundsSilently(this.bar)
    this.store.setWidgetPosition(null)
    this.show()
  }

  private setBoundsSilently(bounds: Rect): void {
    this.suppressSave = true
    this.win.setBounds(bounds)
    // move 事件可能异步派发，稍后再恢复保存
    setTimeout(() => (this.suppressSave = false), 600)
  }

  private clearTimers(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    if (this.closeTimer) clearTimeout(this.closeTimer)
    this.saveTimer = null
    this.closeTimer = null
  }

  private scheduleSavePosition(): void {
    // 原生 Wayland 下读取到的窗口坐标没有意义（恒为 0,0），不保存
    if (this.suppressSave || isNativeWayland()) return
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      if (this.win.isDestroyed()) return
      this.store.setWidgetPosition({ x: this.bar.x, y: this.bar.y })
      // 拖动结束后按新位置重新适配抽屉：靠近屏幕底部时改为向上展开
      if (this.drawer.open && !this.suppressSave) this.applyDrawerBounds()
    }, 400)
  }
}
