/**
 * 跨进程共享的领域类型。
 * 该目录下的代码只能是纯 TypeScript，不得依赖 Electron / Node / DOM，
 * 以便主进程、preload、渲染进程与单元测试共同复用。
 */

/** ISO 星期：1 = 周一 … 7 = 周日（与 dayjs isoWeekday 保持一致） */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7

export const WEEKDAYS: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 7]

export const WEEKDAY_LABELS: Record<Weekday, string> = {
  1: '周一',
  2: '周二',
  3: '周三',
  4: '周四',
  5: '周五',
  6: '周六',
  7: '周日'
}

/** 时间表中的一个节次。所有星期共用同一张时间表 */
export interface TimeSlot {
  id: string
  /** 显示名称，例如“第 1 节”“早读”“晚自习” */
  name: string
  /** 24 小时制 "HH:mm" */
  start: string
  end: string
}

export type TimeSlotInput = Omit<TimeSlot, 'id'> & { id?: string }

/** 课程编辑中维护的课程定义，课程表从中选择课程 */
export interface Course {
  id: string
  name: string
  teacher: string
  room: string
  /** 形如 #RRGGBB 的颜色 */
  color: string
  note: string
  /** 本课程开始时自动展示作业白板抽屉 */
  autoExpandWhiteboard: boolean
}

export type CourseInput = Omit<Course, 'id'> & { id?: string }

/**
 * 课程表上的一格：星期 + 时间表节次 + 课程。
 * 为兼容旧数据，Lesson 仍保留完整的课程字段，由主进程根据课程定义与节次同步。
 */
export interface Lesson {
  id: string
  name: string
  teacher: string
  room: string
  weekday: Weekday
  start: string
  end: string
  /** 形如 #RRGGBB 的颜色 */
  color: string
  note: string
  /** 关联的时间表节次 */
  slotId?: string
  /** 关联的课程定义 */
  courseId?: string
}

/** 新增或编辑课程时提交的数据；没有 id 表示新增 */
export type LessonInput = Omit<Lesson, 'id'> & { id?: string }

/** 在课程表上给某一格选择课程 */
export interface ScheduleEntryInput {
  /** 已有安排时传入，表示替换 */
  id?: string
  weekday: Weekday
  slotId: string
  courseId: string
}

export interface ScheduleData {
  /** 学期第一天（YYYY-MM-DD），用于计算教学周；未配置时为 null */
  semesterStart: string | null
  /** 时间表：课程表的基础 */
  timeSlots: TimeSlot[]
  /** 课程编辑：课程表中可选择的课程 */
  courses: Course[]
  /** 课程表：每条记录都引用一个节次和一门课程 */
  lessons: Lesson[]
}

/* ------------------------------ 作业白板 ------------------------------ */

export interface WhiteboardPoint {
  /** 0 ~ 1，相对于画布宽高的比例，窗口缩放后仍能还原 */
  x: number
  y: number
}

export interface WhiteboardStroke {
  color: string
  /** 线宽（CSS 像素） */
  width: number
  points: WhiteboardPoint[]
}

/**
 * 一块只包含手写内容的白板，按课程区分 —— 抽屉里每个科目一页。
 * 除了手写笔画，还保存该页最近一次 OCR 识别出的文字（便于复制、检索）。
 */
export interface WhiteboardBoard {
  /** 关联课程；null 表示通用白板（当前没有课程时使用） */
  courseId: string | null
  /** 课程名称快照；课程被删除后仍能显示 */
  courseName: string
  strokes: WhiteboardStroke[]
  /** OCR 识别出的文字，可手动修正；没有识别过时为空字符串 */
  ocrText: string
  /** 最近一次 OCR 识别时间（ISO 字符串）；从未识别时为 null */
  ocrUpdatedAt: string | null
  /** 是否把 OCR 文字作为覆盖层显示在白板画布上（非破坏性，手写笔画仍保留） */
  ocrOverlay: boolean
  /** ISO 时间字符串 */
  updatedAt: string
}

export interface WhiteboardData {
  boards: WhiteboardBoard[]
  /** ISO 时间字符串，用于显示最近保存时间 */
  updatedAt: string
}

/** OCR 引擎：系统内置（离线，Windows 系统 OCR）或用户在设置中配置的接口 */
export type OcrEngine = 'system' | 'custom'

export type ThemeMode = 'dark' | 'light'
export type WidgetSize = 'compact' | 'standard' | 'large'

export interface AppSettings {
  alwaysOnTop: boolean
  /** 挂件背景不透明度，0.4 ~ 1。文字始终保持不透明以保证投影可读性 */
  opacity: number
  theme: ThemeMode
  widgetSize: WidgetSize
  showTeacher: boolean
  showNextLesson: boolean
  showCountdown: boolean
  autoLaunch: boolean
  /** OCR 引擎 */
  ocrEngine: OcrEngine
  /** 自定义 OCR 接口地址（http/https），仅 ocrEngine 为 custom 时使用 */
  ocrEndpoint: string
  /** 自定义 OCR 接口密钥，可为空 */
  ocrApiKey: string
  /** 系统 OCR 识别语言（如 zh-Hans-CN）；空字符串表示自动选择 */
  ocrLanguage: string
}

/**
 * 桌面作业白板窗口的当前状态（不持久化）。
 * 字段名沿用之前“抽屉”版本的 IPC 约定，界面已改为停靠在屏幕右半侧的独立白板。
 */
export interface HomeworkDrawerState {
  open: boolean
  /** 当前展示的科目；null 表示由页面自行决定（当前课程或通用白板） */
  courseId: string | null
  /** 是否由课程安排自动展示（课程结束后自动收起） */
  auto: boolean
}

/** 手写识别（Windows 手写识别器）的可用情况 */
export interface OcrHandwritingInfo {
  supported: boolean
  /** 可用的手写识别语言 ID（LCID），例如中文简体为 2052 */
  languages: number[]
  reason: string | null
}

/** 系统 OCR（Windows.Media.Ocr）与手写识别的可用情况 */
export interface OcrRuntimeInfo {
  /** 图片 / 印刷体识别是否可用 */
  supported: boolean
  /** 可用的识别语言标签，例如 zh-Hans-CN */
  languages: string[]
  reason: string | null
  /** 手写笔画识别是否可用 */
  handwriting: OcrHandwritingInfo
}

/** 运行时环境信息（不持久化），用于在界面上说明平台能力与降级情况 */
export interface RuntimeInfo {
  platform: string
  autoLaunch: { supported: boolean; reason: string | null }
  tray: { available: boolean }
  /** 能否由程序控制挂件位置与置顶（原生 Wayland 下不能） */
  windowPositioning: { supported: boolean; reason: string | null }
  shortcuts: Array<{ accelerator: string; description: string; registered: boolean }>
  dataPath: string
  version: string
  /** OCR 能力（系统内置引擎是否可用） */
  ocr: OcrRuntimeInfo
}

/** 主进程广播给所有窗口的完整状态快照 */
export interface AppState {
  schedule: ScheduleData
  settings: AppSettings
  whiteboard: WhiteboardData
  runtime: RuntimeInfo
}

/** 两节课程的时间冲突 */
export interface LessonConflict {
  a: Lesson
  b: Lesson
}
