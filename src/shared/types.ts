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
  /** 本课程开始时自动展开白板 */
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

/** 一块只包含手写内容的白板，按课程区分 */
export interface WhiteboardBoard {
  /** 关联课程；null 表示通用白板（当前没有课程时使用） */
  courseId: string | null
  /** 课程名称快照；课程被删除后仍能显示 */
  courseName: string
  strokes: WhiteboardStroke[]
  /** ISO 时间字符串 */
  updatedAt: string
}

export interface WhiteboardData {
  boards: WhiteboardBoard[]
  /** ISO 时间字符串，用于显示最近保存时间 */
  updatedAt: string
}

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
