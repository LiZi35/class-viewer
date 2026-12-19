/**
 * 主进程入口：单实例锁 → 初始化存储 → 创建挂件 / 托盘 / 快捷键 → 注册 IPC 与系统事件。
 */
import { app, BrowserWindow, powerMonitor, screen, type Tray } from 'electron'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { IPC, MANAGER_TABS, type ManagerTab } from '../shared/ipc'
import { AppStore } from './services/store'
import { AppController } from './controller'
import { OcrService } from './services/ocr'
import { WidgetWindow } from './windows/widget'
import { WhiteboardWindow } from './windows/whiteboard'
import { ManagerWindow } from './windows/manager'
import { registerIpcHandlers } from './ipc'
import { createTray } from './tray'
import { registerShortcuts, unregisterShortcuts } from './shortcuts'

// Linux Wayland 协议不允许应用自行设置窗口位置与置顶。可设置 CLASS_VIEWER_X11=1 改用 XWayland 运行，
// 以获得定位与置顶能力；默认不强制，因为部分显卡驱动在 XWayland 下无法正常渲染 Electron 窗口。
if (process.platform === 'linux' && process.env['CLASS_VIEWER_X11'] === '1') {
  app.commandLine.appendSwitch('ozone-platform', 'x11')
}

app.setName('class-viewer')

// 教室电脑上只允许运行一个实例；重复启动时把已有挂件显示出来
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  bootstrap()
}

function bootstrap(): void {
  let ctrl: AppController | null = null
  // 托盘对象需要被强引用，否则可能被垃圾回收导致图标消失
  let tray: Tray | null = null
  let stopHomeworkAutoShow: (() => void) | null = null
  let quitting = false

  // 命令行参数 --manager[=slots|week|courses|whiteboard|settings|data] 直接打开课程管理窗口
  // （可用于创建“课程管理”快捷方式）
  const managerTabFromArgs = (argv: readonly string[]): ManagerTab | null => {
    for (const arg of argv) {
      if (arg === '--manager') return 'week'
      const tab = arg.startsWith('--manager=') ? arg.slice('--manager='.length) : null
      // 旧版本的 list 标签页改名为课程表（week）
      if (tab === 'list') return 'week'
      if (tab && (MANAGER_TABS as readonly string[]).includes(tab)) return tab as ManagerTab
    }
    return null
  }

  app.on('second-instance', (_event, argv) => {
    if (!ctrl) return
    ctrl.showWidget()
    const tab = managerTabFromArgs(argv)
    if (tab) ctrl.openManager(tab)
  })

  const quit = (): void => {
    quitting = true
    stopHomeworkAutoShow?.()
    ctrl?.widget.destroy()
    ctrl?.whiteboard?.destroy()
    ctrl?.manager.destroy()
    app.quit()
  }

  app.whenReady().then(() => {
    electronApp.setAppUserModelId('com.class-viewer.app')
    // 开发环境 F12 打开调试工具；生产环境屏蔽 Ctrl+R 刷新
    app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))

    const store = new AppStore()
    const ocr = new OcrService(() => store.getSettings())
    const controller = new AppController(store, ocr)
    ctrl = controller
    controller.manager = new ManagerWindow(
      () => store.getSettings().theme,
      process.platform === 'linux' ? icon : undefined
    )
    registerIpcHandlers(controller, ocr)

    // 先尝试创建托盘，再决定挂件是否需要在任务栏显示（托盘不可用时作为恢复入口）
    controller.widget = new WidgetWindow(store, { showInTaskbar: false })
    controller.whiteboard = new WhiteboardWindow(
      () => store.getSettings().theme,
      () => store.getSettings().alwaysOnTop,
      icon
    )
    controller.whiteboard.onClosedByUser = () => controller.notifyHomeworkWindowClosed()
    // 挂件被系统关闭（等同于隐藏）时，与手动隐藏保持一致，一并向右半屏白板发出收起
    controller.widget.win.on('hide', () => {
      if (controller.homeworkDrawerState?.open) controller.closeHomeworkDrawer()
    })
    tray = createTray(controller, icon, quit)
    controller.trayAvailable = tray !== null
    if (!tray) controller.widget.win.setSkipTaskbar(false)

    controller.shortcuts = registerShortcuts([
      {
        accelerator: 'CommandOrControl+Alt+K',
        description: '显示 / 隐藏挂件',
        run: () => controller.toggleWidget()
      },
      {
        accelerator: 'CommandOrControl+Alt+L',
        description: '打开课程管理',
        run: () => controller.openManager('week')
      },
      {
        accelerator: 'CommandOrControl+Alt+B',
        description: '显示 / 隐藏作业白板',
        run: () => controller.toggleHomeworkDrawer()
      }
    ])

    // 到点自动展示作业白板抽屉（课程勾选“自动展开白板”或自习课）
    stopHomeworkAutoShow = controller.startHomeworkAutoShow()

    // 系统 OCR / 手写识别能力在后台检测，完成后广播给界面（不阻塞启动）
    void ocr
      .refresh()
      .then(() => controller.broadcast())
      .catch((error) => console.warn('[ocr] 初始化检测失败', error))

    // 显示器插拔、分辨率或缩放变化：确保挂件可见，展开的白板继续贴住右半屏
    const onDisplayChange = (): void => {
      controller.widget.ensureOnScreen()
      controller.whiteboard.ensureOnScreen(controller.widget.barBounds)
    }
    screen.on('display-added', onDisplayChange)
    screen.on('display-removed', onDisplayChange)
    screen.on('display-metrics-changed', onDisplayChange)

    // 休眠唤醒 / 解锁后立即刷新时间（系统时间可能已大幅变化）
    const notifyResume = (): void => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send(IPC.systemResumed)
      controller.checkHomeworkAutoShow()
    }
    powerMonitor.on('resume', notifyResume)
    powerMonitor.on('unlock-screen', notifyResume)

    const initialTab = managerTabFromArgs(process.argv)
    if (initialTab) controller.openManager(initialTab)

    // macOS 点击 Dock 图标时显示挂件
    app.on('activate', () => controller.showWidget())
  })

  // 挂件常驻：管理窗口关闭不应退出程序，只有托盘“退出”才真正退出
  app.on('window-all-closed', () => {
    if (quitting) app.quit()
  })

  app.on('before-quit', () => {
    quitting = true
    stopHomeworkAutoShow?.()
    ctrl?.widget.destroy()
    ctrl?.whiteboard?.destroy()
  })

  app.on('will-quit', () => {
    unregisterShortcuts()
    tray?.destroy()
  })
}
