/**
 * 应用控制器：串联存储、窗口与系统能力。
 * 所有状态修改都经过这里，修改后统一广播最新状态，保证挂件、管理窗口、托盘始终一致。
 */
import { randomUUID } from 'node:crypto'
import { app, BrowserWindow } from 'electron'
import type {
  AppSettings,
  AppState,
  Lesson,
  LessonInput,
  RuntimeInfo,
  ScheduleData
} from '../shared/types'
import { DEFAULT_SETTINGS, createSampleSchedule } from '../shared/defaults'
import { IPC, type ManagerTab } from '../shared/ipc'
import { describeConflicts, findConflictsFor } from '../shared/validation'
import type { AppStore } from './services/store'
import { applyAutoLaunch, getAutoLaunchSupport, readAutoLaunch } from './services/autoLaunch'
import { getWindowPositioning } from './services/platform'
import type { WidgetWindow } from './windows/widget'
import type { ManagerWindow } from './windows/manager'
import type { ShortcutStatus } from './shortcuts'

export class AppController {
  widget!: WidgetWindow
  manager!: ManagerWindow
  trayAvailable = false
  shortcuts: ShortcutStatus[] = []
  private readonly listeners = new Set<() => void>()

  constructor(readonly store: AppStore) {
    // 以系统实际的开机启动状态为准（用户可能在系统设置里关闭过）
    const actual = readAutoLaunch()
    if (actual !== null && actual !== store.getSettings().autoLaunch) {
      store.setSettings({ ...store.getSettings(), autoLaunch: actual })
    }
    store.on('schedule', () => this.broadcast())
    store.on('settings', (next, prev) => {
      this.applySettingsSideEffects(next, prev)
      this.broadcast()
    })
  }

  /** 状态变化时的额外订阅（例如托盘菜单刷新） */
  onChange(listener: () => void): void {
    this.listeners.add(listener)
  }

  runtime(): RuntimeInfo {
    return {
      platform: process.platform,
      autoLaunch: getAutoLaunchSupport(),
      tray: { available: this.trayAvailable },
      windowPositioning: getWindowPositioning(),
      shortcuts: this.shortcuts,
      dataPath: this.store.path,
      version: app.getVersion()
    }
  }

  getState(): AppState {
    return {
      schedule: this.store.getSchedule(),
      settings: this.store.getSettings(),
      runtime: this.runtime()
    }
  }

  broadcast(): void {
    const state = this.getState()
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(IPC.stateChanged, state)
    }
    this.listeners.forEach((fn) => fn())
  }

  /* ---------------- 课程 ---------------- */

  saveLesson(input: LessonInput): Lesson {
    const schedule = this.store.getSchedule()
    if (input.id && !schedule.lessons.some((l) => l.id === input.id)) {
      throw new Error('要编辑的课程不存在，可能已被删除')
    }
    const conflicts = findConflictsFor(input, schedule.lessons)
    if (conflicts.length > 0) {
      const lesson = { ...input, id: input.id ?? '' } as Lesson
      throw new Error(`时间冲突：${describeConflicts(conflicts.map((c) => ({ a: lesson, b: c })))}`)
    }
    const lesson: Lesson = { ...input, id: input.id ?? randomUUID() }
    const lessons = input.id
      ? schedule.lessons.map((l) => (l.id === input.id ? lesson : l))
      : [...schedule.lessons, lesson]
    this.store.setSchedule({ ...schedule, lessons })
    return lesson
  }

  deleteLesson(id: string): void {
    const schedule = this.store.getSchedule()
    const lessons = schedule.lessons.filter((l) => l.id !== id)
    if (lessons.length === schedule.lessons.length) throw new Error('课程不存在，可能已被删除')
    this.store.setSchedule({ ...schedule, lessons })
  }

  setSemesterStart(date: string | null): void {
    this.store.setSchedule({ ...this.store.getSchedule(), semesterStart: date })
  }

  replaceSchedule(schedule: ScheduleData): void {
    this.store.setSchedule(schedule)
  }

  loadSampleSchedule(): void {
    const sample = createSampleSchedule(randomUUID)
    // 保留已配置的学期开始日期
    this.store.setSchedule({ ...sample, semesterStart: this.store.getSchedule().semesterStart })
  }

  clearSchedule(): void {
    this.store.setSchedule({ ...this.store.getSchedule(), lessons: [] })
  }

  /* ---------------- 设置 ---------------- */

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const current = this.store.getSettings()
    const next = { ...current, ...patch }
    if (next.autoLaunch !== current.autoLaunch) {
      const support = getAutoLaunchSupport()
      if (!support.supported) throw new Error(support.reason ?? '当前环境不支持开机启动')
      applyAutoLaunch(next.autoLaunch)
    }
    return this.store.setSettings(next)
  }

  resetSettings(): AppSettings {
    // 开机启动属于系统级配置，恢复默认时同样关闭
    return this.updateSettings({ ...DEFAULT_SETTINGS })
  }

  private applySettingsSideEffects(next: AppSettings, prev: AppSettings): void {
    if (next.alwaysOnTop !== prev.alwaysOnTop) this.widget?.applyAlwaysOnTop(next.alwaysOnTop)
    if (next.widgetSize !== prev.widgetSize) this.widget?.applySize(next.widgetSize)
    if (next.theme !== prev.theme) this.manager?.applyTheme(next.theme)
  }

  /* ---------------- 窗口 ---------------- */

  openManager(tab: ManagerTab = 'week'): void {
    this.manager.open(tab)
  }

  toggleWidget(): void {
    this.widget.toggle()
    this.listeners.forEach((fn) => fn())
  }

  hideWidget(): void {
    this.widget.hide()
    this.listeners.forEach((fn) => fn())
  }

  showWidget(): void {
    this.widget.show()
    this.listeners.forEach((fn) => fn())
  }

  /** 只接受来自本应用窗口的 IPC 调用 */
  isTrustedSender(contents: Electron.WebContents): boolean {
    return contents === this.widget?.win.webContents || contents === this.manager?.webContents
  }
}
