/**
 * 应用控制器：串联存储、窗口与系统能力。
 * 所有状态修改都经过这里，修改后统一广播最新状态，保证挂件、管理窗口、作业白板抽屉始终一致。
 */
import { randomUUID } from 'node:crypto'
import { app, BrowserWindow } from 'electron'
import type {
  AppSettings,
  AppState,
  Course,
  CourseInput,
  HomeworkDrawerState,
  Lesson,
  LessonInput,
  RuntimeInfo,
  ScheduleData,
  ScheduleEntryInput,
  TimeSlot,
  TimeSlotInput,
  WhiteboardData
} from '../shared/types'
import { DEFAULT_SETTINGS, createSampleSchedule } from '../shared/defaults'
import { IPC, type ManagerTab } from '../shared/ipc'
import { describeConflicts, findConflictsFor } from '../shared/validation'
import {
  buildLesson,
  findCourseForLesson,
  findCurrentLessonForDate,
  findTimeSlotConflict,
  localDateKey,
  shouldAutoShowHomework
} from '../shared/structure'
import type { AppStore } from './services/store'
import type { OcrService } from './services/ocr'
import type { WhiteboardDataInput } from '../shared/whiteboard'
import { applyAutoLaunch, getAutoLaunchSupport, readAutoLaunch } from './services/autoLaunch'
import { getWindowPositioning } from './services/platform'
import type { WidgetWindow } from './windows/widget'
import type { WhiteboardWindow } from './windows/whiteboard'
import type { ManagerWindow } from './windows/manager'
import type { ShortcutStatus } from './shortcuts'

export class AppController {
  widget!: WidgetWindow
  whiteboard!: WhiteboardWindow
  manager!: ManagerWindow
  trayAvailable = false
  shortcuts: ShortcutStatus[] = []
  private readonly listeners = new Set<() => void>()
  /** 已经自动展示过作业白板的“日期 + 课程”，避免用户手动关闭后同一节课反复弹出 */
  private autoHomeworkKey: string | null = null

  constructor(
    readonly store: AppStore,
    readonly ocr?: OcrService
  ) {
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
    store.on('whiteboard', () => this.broadcast())
  }

  /** 状态变化时的额外订阅（例如托盘菜单刷新） */
  onChange(listener: () => void): void {
    this.listeners.add(listener)
  }

  private notifyChange(): void {
    this.listeners.forEach((fn) => fn())
  }

  runtime(): RuntimeInfo {
    return {
      platform: process.platform,
      autoLaunch: getAutoLaunchSupport(),
      tray: { available: this.trayAvailable },
      windowPositioning: getWindowPositioning(),
      shortcuts: this.shortcuts,
      dataPath: this.store.path,
      version: app.getVersion(),
      ocr: this.ocr?.systemInfo() ?? {
        supported: false,
        languages: [],
        reason: 'OCR 服务未初始化',
        handwriting: { supported: false, languages: [], reason: 'OCR 服务未初始化' }
      }
    }
  }

  getState(): AppState {
    return {
      schedule: this.store.getSchedule(),
      settings: this.store.getSettings(),
      whiteboard: this.store.getWhiteboard(),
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

  /* ---------------- 课程表 ---------------- */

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
    const next = this.store.setSchedule({ ...schedule, lessons })
    return next.lessons.find((item) => item.id === lesson.id) ?? lesson
  }

  deleteLesson(id: string): void {
    const schedule = this.store.getSchedule()
    const lessons = schedule.lessons.filter((l) => l.id !== id)
    if (lessons.length === schedule.lessons.length) throw new Error('课程不存在，可能已被删除')
    this.store.setSchedule({ ...schedule, lessons })
  }

  /** 在课程表的某一格选择课程；已有安排时直接替换 */
  saveScheduleEntry(input: ScheduleEntryInput): Lesson {
    const schedule = this.store.getSchedule()
    const slot = schedule.timeSlots.find((item) => item.id === input.slotId)
    if (!slot) throw new Error('所选节次不存在，请先在时间表中添加')
    const course = schedule.courses.find((item) => item.id === input.courseId)
    if (!course) throw new Error('所选课程不存在，请先在课程编辑中添加')

    if (input.id && !schedule.lessons.some((lesson) => lesson.id === input.id)) {
      throw new Error('要修改的课程安排不存在，可能已被删除')
    }
    const sameCell = schedule.lessons.find(
      (lesson) => lesson.weekday === input.weekday && lesson.slotId === slot.id
    )
    if (sameCell && input.id && sameCell.id !== input.id) {
      throw new Error('这一格已经有课程，请先移除原课程')
    }

    const lesson = buildLesson(
      slot,
      course,
      input.weekday,
      input.id ?? sameCell?.id ?? randomUUID()
    )
    const conflicts = findConflictsFor(lesson, schedule.lessons)
    if (conflicts.length > 0) {
      throw new Error(
        `时间冲突：${describeConflicts(conflicts.map((item) => ({ a: lesson, b: item })))}`
      )
    }
    const lessons = schedule.lessons.some((item) => item.id === lesson.id)
      ? schedule.lessons.map((item) => (item.id === lesson.id ? lesson : item))
      : [...schedule.lessons, lesson]
    const next = this.store.setSchedule({ ...schedule, lessons })
    return next.lessons.find((item) => item.id === lesson.id) ?? lesson
  }

  deleteScheduleEntry(id: string): void {
    this.deleteLesson(id)
  }

  /* ---------------- 时间表 ---------------- */

  saveTimeSlot(input: TimeSlotInput): TimeSlot {
    const schedule = this.store.getSchedule()
    if (input.id && !schedule.timeSlots.some((slot) => slot.id === input.id)) {
      throw new Error('要编辑的节次不存在，可能已被删除')
    }
    const slot: TimeSlot = {
      ...input,
      id: input.id ?? randomUUID()
    }
    const conflict = findTimeSlotConflict(
      slot,
      schedule.timeSlots.filter((item) => item.id !== slot.id)
    )
    if (conflict) {
      throw new Error(
        `时间冲突：与「${conflict.name} ${conflict.start}-${conflict.end}」重叠，相邻节次不算冲突`
      )
    }
    const timeSlots = input.id
      ? schedule.timeSlots.map((item) => (item.id === slot.id ? slot : item))
      : [...schedule.timeSlots, slot]
    const lessons = schedule.lessons.map((lesson) =>
      lesson.slotId === slot.id ? { ...lesson, start: slot.start, end: slot.end } : lesson
    )
    const next = this.store.setSchedule({ ...schedule, timeSlots, lessons })
    return next.timeSlots.find((item) => item.id === slot.id) ?? slot
  }

  deleteTimeSlot(id: string): void {
    const schedule = this.store.getSchedule()
    const slot = schedule.timeSlots.find((item) => item.id === id)
    if (!slot) throw new Error('节次不存在，可能已被删除')
    const used = schedule.lessons.filter((lesson) => lesson.slotId === id).length
    if (used > 0) throw new Error(`「${slot.name}」上还有 ${used} 节课，请先在课程表中移除`)
    if (schedule.timeSlots.length <= 1) throw new Error('至少保留一个节次')
    this.store.setSchedule({
      ...schedule,
      timeSlots: schedule.timeSlots.filter((item) => item.id !== id)
    })
  }

  /* ---------------- 课程编辑 ---------------- */

  saveCourse(input: CourseInput): Course {
    const schedule = this.store.getSchedule()
    if (input.id && !schedule.courses.some((course) => course.id === input.id)) {
      throw new Error('要编辑的课程不存在，可能已被删除')
    }
    const course: Course = { ...input, id: input.id ?? randomUUID() }
    const courses = input.id
      ? schedule.courses.map((item) => (item.id === course.id ? course : item))
      : [...schedule.courses, course]
    const lessons = schedule.lessons.map((lesson) =>
      lesson.courseId === course.id
        ? {
            ...lesson,
            name: course.name,
            teacher: course.teacher,
            room: course.room,
            color: course.color,
            note: course.note
          }
        : lesson
    )
    const next = this.store.setSchedule({ ...schedule, courses, lessons })
    return next.courses.find((item) => item.id === course.id) ?? course
  }

  deleteCourse(id: string): void {
    const schedule = this.store.getSchedule()
    const course = schedule.courses.find((item) => item.id === id)
    if (!course) throw new Error('课程不存在，可能已被删除')
    const used = schedule.lessons.filter((lesson) => lesson.courseId === id).length
    if (used > 0) throw new Error(`「${course.name}」已在课程表中使用 ${used} 次，请先移除`)
    this.store.setSchedule({
      ...schedule,
      courses: schedule.courses.filter((item) => item.id !== id)
    })
  }

  /* ---------------- 学期 / 导入导出 ---------------- */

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
    // 只清空课程表安排，时间表与课程定义保留，方便重新排课
    this.store.setSchedule({ ...this.store.getSchedule(), lessons: [] })
  }

  /* ---------------- 桌面作业白板 ---------------- */

  saveWhiteboard(data: WhiteboardDataInput): WhiteboardData {
    return this.store.setWhiteboard({ ...data, updatedAt: new Date().toISOString() })
  }

  /** 手动或自动展开右半屏白板；courseId 为 null 时由界面决定展示哪一页 */
  openHomeworkDrawer(courseId: string | null = null, auto = false): void {
    if (!this.widget?.isVisible) this.widget?.show()
    this.whiteboard?.open(courseId, auto, this.widget?.barBounds ?? null)
    this.notifyChange()
  }

  closeHomeworkDrawer(): void {
    this.whiteboard?.close()
    this.notifyChange()
  }

  /** 白板窗口被系统关闭（Alt+F4 等）后刷新托盘与挂件；窗口内部已经完成状态收尾 */
  notifyHomeworkWindowClosed(): void {
    this.notifyChange()
  }

  toggleHomeworkDrawer(courseId: string | null = null): void {
    if (this.homeworkDrawerState?.open) this.closeHomeworkDrawer()
    else this.openHomeworkDrawer(courseId, false)
  }

  get homeworkDrawerState(): HomeworkDrawerState | null {
    return this.whiteboard?.state ?? null
  }

  /**
   * 检查当前课程是否需要自动展示作业白板抽屉：
   * 勾选了“自动展开白板”的课程、以及自习课会自动展示；每节课只触发一次。
   * 自动展示的抽屉会在该节课结束后收起；用户手动打开过的不受影响。
   * 返回本次是否展开了 / 收起了抽屉，便于测试。
   */
  checkHomeworkAutoShow(now = new Date()): { opened: boolean; closed: boolean } {
    const schedule = this.store.getSchedule()
    const lesson = findCurrentLessonForDate(schedule.lessons, now)
    const key = lesson ? `${localDateKey(now)}:${lesson.id}` : null
    const drawer = this.homeworkDrawerState

    // 挂件被用户隐藏时不打扰；等挂件再次显示后（下一轮检查）照常自动展示
    if (lesson && this.widget?.isVisible && key !== this.autoHomeworkKey) {
      const shouldShow = shouldAutoShowHomework(lesson, {
        courses: schedule.courses,
        timeSlots: schedule.timeSlots
      })
      if (shouldShow) {
        this.autoHomeworkKey = key
        this.openHomeworkDrawer(findCourseForLesson(lesson, schedule.courses)?.id ?? null, true)
        return { opened: true, closed: false }
      }
    }

    if (drawer?.open && drawer.auto && (!lesson || key !== this.autoHomeworkKey)) {
      this.closeHomeworkDrawer()
      this.autoHomeworkKey = null
      return { opened: false, closed: true }
    }
    return { opened: false, closed: false }
  }

  /** 启动定时检查，返回停止函数 */
  startHomeworkAutoShow(intervalMs = 5_000): () => void {
    this.checkHomeworkAutoShow()
    const timer = setInterval(() => this.checkHomeworkAutoShow(), intervalMs)
    return () => clearInterval(timer)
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
    if (next.alwaysOnTop !== prev.alwaysOnTop) {
      this.widget?.applyAlwaysOnTop(next.alwaysOnTop)
      this.whiteboard?.applyAlwaysOnTop(next.alwaysOnTop)
    }
    if (next.widgetSize !== prev.widgetSize) this.widget?.applySize(next.widgetSize)
    if (next.theme !== prev.theme) {
      this.manager?.applyTheme(next.theme)
      this.whiteboard?.applyTheme()
    }
  }

  /* ---------------- 窗口 ---------------- */

  openManager(tab: ManagerTab = 'week'): void {
    this.manager.open(tab)
  }

  toggleWidget(): void {
    if (this.widget.isVisible) this.closeHomeworkDrawer()
    this.widget.toggle()
    this.listeners.forEach((fn) => fn())
  }

  hideWidget(): void {
    this.closeHomeworkDrawer()
    this.widget.hide()
    this.listeners.forEach((fn) => fn())
  }

  showWidget(): void {
    this.widget.show()
    this.listeners.forEach((fn) => fn())
  }

  /** 只接受来自本应用窗口的 IPC 调用 */
  isTrustedSender(contents: Electron.WebContents): boolean {
    return (
      contents === this.widget?.win.webContents ||
      contents === this.whiteboard?.webContents ||
      contents === this.manager?.webContents
    )
  }
}
