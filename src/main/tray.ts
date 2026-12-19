/**
 * 系统托盘：挂件不在任务栏显示时的主要恢复入口。
 * 某些 Linux 桌面环境不支持托盘，创建失败时返回 null，由调用方改为在任务栏显示挂件。
 */
import { Menu, Tray, nativeImage } from 'electron'
import type { AppController } from './controller'

/** 托盘菜单回调中的异常不能抛到主进程顶层，否则会弹出系统错误框 */
function safe(fn: () => void): () => void {
  return () => {
    try {
      fn()
    } catch (error) {
      console.warn('[tray] 操作失败', error)
    }
  }
}

export function createTray(ctrl: AppController, iconPath: string, onQuit: () => void): Tray | null {
  let tray: Tray
  try {
    const image = nativeImage.createFromPath(iconPath)
    const size = process.platform === 'darwin' ? 18 : 16
    tray = new Tray(image.isEmpty() ? image : image.resize({ width: size, height: size }))
  } catch (error) {
    console.warn('[tray] 当前系统不支持托盘', error)
    return null
  }
  tray.setToolTip('class-viewer')

  const refresh = (): void => {
    if (tray.isDestroyed()) return
    const settings = ctrl.store.getSettings()
    const autoLaunch = ctrl.runtime().autoLaunch
    const menu = Menu.buildFromTemplate([
      {
        label: ctrl.widget.isVisible ? '隐藏挂件' : '显示挂件',
        click: () => ctrl.toggleWidget()
      },
      { label: '课程管理…', click: () => ctrl.openManager('week') },
      {
        label: ctrl.homeworkDrawerState?.open ? '收起作业白板' : '打开右半屏作业白板…',
        click: () => ctrl.toggleHomeworkDrawer()
      },
      { label: '设置…', click: () => ctrl.openManager('settings') },
      { type: 'separator' },
      {
        label: '始终置顶',
        type: 'checkbox',
        checked: settings.alwaysOnTop,
        click: (item) => safe(() => ctrl.updateSettings({ alwaysOnTop: item.checked }))()
      },
      {
        label: '开机启动',
        type: 'checkbox',
        checked: settings.autoLaunch,
        enabled: autoLaunch.supported,
        toolTip: autoLaunch.reason ?? undefined,
        click: (item) => safe(() => ctrl.updateSettings({ autoLaunch: item.checked }))()
      },
      { label: '重置挂件位置', click: () => ctrl.widget.resetPosition() },
      { type: 'separator' },
      { label: '退出', click: onQuit }
    ])
    tray.setContextMenu(menu)
  }

  // Windows / Linux 单击托盘图标切换挂件显示；macOS 单击默认弹出菜单
  tray.on('click', () => {
    if (process.platform !== 'darwin') ctrl.toggleWidget()
  })
  ctrl.onChange(refresh)
  ctrl.widget.win.on('show', refresh)
  ctrl.widget.win.on('hide', refresh)
  refresh()
  return tray
}
