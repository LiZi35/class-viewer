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

/** 一节课程。时间采用 24 小时制 "HH:mm" 字符串，便于阅读、编辑与导入导出 */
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
}

/** 新增或编辑课程时提交的数据；没有 id 表示新增 */
export type LessonInput = Omit<Lesson, 'id'> & { id?: string }

export interface ScheduleData {
  /** 学期第一天（YYYY-MM-DD），用于计算教学周；未配置时为 null */
  semesterStart: string | null
  lessons: Lesson[]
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
  runtime: RuntimeInfo
}

/** 两节课程的时间冲突 */
export interface LessonConflict {
  a: Lesson
  b: Lesson
}
