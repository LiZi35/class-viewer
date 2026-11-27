/**
 * 主进程 <-> 渲染进程通信契约。
 * preload 依据这里的接口实现 window.api，主进程依据同一套通道名注册处理函数，
 * 两侧共享类型，避免通道名与参数拼写不一致。
 */
import type {
  AppSettings,
  AppState,
  Course,
  CourseInput,
  Lesson,
  LessonInput,
  ScheduleEntryInput,
  TimeSlot,
  TimeSlotInput,
  WhiteboardData
} from './types'

export const IPC = {
  getState: 'state:get',
  stateChanged: 'state:changed',
  systemResumed: 'system:resumed',
  managerNavigate: 'manager:navigate',

  saveLesson: 'schedule:save-lesson',
  deleteLesson: 'schedule:delete-lesson',
  saveTimeSlot: 'schedule:save-time-slot',
  deleteTimeSlot: 'schedule:delete-time-slot',
  saveCourse: 'schedule:save-course',
  deleteCourse: 'schedule:delete-course',
  saveScheduleEntry: 'schedule:save-entry',
  deleteScheduleEntry: 'schedule:delete-entry',
  setSemesterStart: 'schedule:set-semester-start',
  importSchedule: 'schedule:import',
  exportSchedule: 'schedule:export',
  loadSampleSchedule: 'schedule:load-sample',
  clearSchedule: 'schedule:clear',

  saveWhiteboard: 'whiteboard:save',
  openWhiteboard: 'whiteboard:open',
  whiteboardSelectBoard: 'whiteboard:select-board',

  updateSettings: 'settings:update',
  resetSettings: 'settings:reset',

  openManager: 'window:open-manager',
  hideWidget: 'window:hide-widget'
} as const

/** 所有 invoke 调用统一返回该结构，渲染进程无需依赖异常跨进程传递 */
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string }

export const MANAGER_TABS = ['slots', 'week', 'courses', 'whiteboard', 'settings', 'data'] as const
export type ManagerTab = (typeof MANAGER_TABS)[number]

export const MANAGER_TAB_LABELS: Record<ManagerTab, string> = {
  slots: '时间表',
  week: '课程表',
  courses: '课程编辑',
  whiteboard: '作业白板',
  settings: '个性化设置',
  data: '数据管理'
}

export type FileActionResult =
  { canceled: true } | { canceled: false; count: number; filePath: string }

export interface ElectronApi {
  getState(): Promise<IpcResult<AppState>>

  saveLesson(input: LessonInput): Promise<IpcResult<Lesson>>
  deleteLesson(id: string): Promise<IpcResult<void>>
  saveTimeSlot(input: TimeSlotInput): Promise<IpcResult<TimeSlot>>
  deleteTimeSlot(id: string): Promise<IpcResult<void>>
  saveCourse(input: CourseInput): Promise<IpcResult<Course>>
  deleteCourse(id: string): Promise<IpcResult<void>>
  saveScheduleEntry(input: ScheduleEntryInput): Promise<IpcResult<Lesson>>
  deleteScheduleEntry(id: string): Promise<IpcResult<void>>
  setSemesterStart(date: string | null): Promise<IpcResult<void>>
  importSchedule(): Promise<IpcResult<FileActionResult>>
  exportSchedule(): Promise<IpcResult<FileActionResult>>
  loadSampleSchedule(): Promise<IpcResult<void>>
  clearSchedule(): Promise<IpcResult<void>>

  saveWhiteboard(data: WhiteboardData): Promise<IpcResult<WhiteboardData>>
  openWhiteboard(courseId?: string | null): Promise<IpcResult<void>>
  /** 白板窗口已打开时，主进程通知它切换到指定课程的白板（null 为通用白板） */
  onWhiteboardSelectBoard(listener: (courseId: string | null) => void): () => void

  updateSettings(patch: Partial<AppSettings>): Promise<IpcResult<AppSettings>>
  resetSettings(): Promise<IpcResult<AppSettings>>

  openManager(tab?: ManagerTab): Promise<IpcResult<void>>
  hideWidget(): Promise<IpcResult<void>>

  /** 订阅状态变化，返回取消订阅函数 */
  onStateChanged(listener: (state: AppState) => void): () => void
  /** 系统从休眠/锁屏恢复时触发，用于立即刷新时间 */
  onSystemResumed(listener: () => void): () => void
  /** 管理窗口已打开时，被要求切换到指定标签页 */
  onManagerNavigate(listener: (tab: ManagerTab) => void): () => void
}
