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
  HomeworkDrawerState,
  Lesson,
  LessonInput,
  OcrEngine,
  OcrRuntimeInfo,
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
  openHomeworkDrawer: 'homework:open-drawer',
  closeHomeworkDrawer: 'homework:close-drawer',
  toggleHomeworkDrawer: 'homework:toggle-drawer',
  getHomeworkDrawerState: 'homework:drawer-state',
  homeworkDrawerChanged: 'homework:drawer-changed',

  ocrRecognizeImage: 'ocr:recognize-image',
  ocrRecognizeBoard: 'ocr:recognize-board',
  ocrRecognizeFile: 'ocr:recognize-file',
  ocrRecognizeClipboard: 'ocr:recognize-clipboard',
  ocrRefresh: 'ocr:refresh',
  copyText: 'clipboard:write-text',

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

/** OCR 识别结果 */
export interface OcrResult {
  text: string
  engine: OcrEngine
  /** 实际使用的识别方式：手写笔画 / 图片 / 自定义接口 */
  method: 'handwriting' | 'image' | 'custom'
  /** 实际使用的识别语言；自定义接口未指定时为 null */
  language: string | null
}

/** 手写识别只需要笔画的坐标，颜色 / 粗细对识别没有意义 */
export interface OcrInkStroke {
  points: Array<{ x: number; y: number }>
}

/** 识别一页白板：手写笔画优先用系统手写识别，图片用于印刷体兜底 */
export interface OcrBoardRequest {
  /** 渲染好的白板截图（PNG data URL） */
  image: string
  strokes: OcrInkStroke[]
}

/** 从磁盘图片识别：用户取消时返回 canceled */
export type OcrFileResult = { canceled: true } | ({ canceled: false; fileName: string } & OcrResult)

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

  /** 打开作业白板抽屉；courseId 为 undefined / null 时展示当前课程或上一次的科目 */
  openHomeworkDrawer(courseId?: string | null): Promise<IpcResult<void>>
  closeHomeworkDrawer(): Promise<IpcResult<void>>
  toggleHomeworkDrawer(courseId?: string | null): Promise<IpcResult<void>>
  getHomeworkDrawerState(): Promise<IpcResult<HomeworkDrawerState>>
  /** 挂件中订阅抽屉状态变化（展开、收起、自动展示切换科目） */
  onHomeworkDrawerChanged(listener: (state: HomeworkDrawerState) => void): () => void

  /** 识别渲染进程渲染好的白板图片（PNG data URL） */
  ocrRecognizeImage(imageDataUrl: string): Promise<IpcResult<OcrResult>>
  /** 识别一页白板：手写笔画用系统手写识别，失败时用图片 OCR 兜底 */
  ocrRecognizeBoard(request: OcrBoardRequest): Promise<IpcResult<OcrResult>>
  /** 选择一张图片文件并识别 */
  ocrRecognizeFile(): Promise<IpcResult<OcrFileResult>>
  /** 识别剪贴板中的图片 */
  ocrRecognizeClipboard(): Promise<IpcResult<OcrResult>>
  /** 重新检测系统 OCR / 手写识别能力（启动检测失败后可手动重试） */
  refreshOcr(): Promise<IpcResult<OcrRuntimeInfo>>
  /** 把文字写入系统剪贴板（挂件窗口没有 Element Plus 提示，复制结果在此完成） */
  copyText(text: string): Promise<IpcResult<void>>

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
