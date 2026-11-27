import type { AppSettings, Lesson, ScheduleData, Weekday } from './types'

export const DEFAULT_SETTINGS: Readonly<AppSettings> = Object.freeze({
  alwaysOnTop: true,
  opacity: 0.96,
  theme: 'light',
  widgetSize: 'compact',
  showTeacher: true,
  showNextLesson: true,
  showCountdown: true,
  autoLaunch: false
})

/** 课程颜色预设：在深色与浅色背景下都有足够辨识度，且彼此区分明显 */
export const PRESET_COLORS = [
  '#4F8EF7',
  '#2BB673',
  '#F5A524',
  '#E5484D',
  '#8E6CEF',
  '#12A5B8',
  '#E0679B',
  '#7A8B99'
] as const

/** 常见的中小学作息时间，用于示例数据与“快速填充时间”下拉 */
export const DEFAULT_PERIODS: ReadonlyArray<{ start: string; end: string }> = [
  { start: '08:00', end: '08:45' },
  { start: '08:55', end: '09:40' },
  { start: '10:00', end: '10:45' },
  { start: '10:55', end: '11:40' },
  { start: '14:00', end: '14:45' },
  { start: '14:55', end: '15:40' },
  { start: '15:50', end: '16:35' }
]

interface SubjectDef {
  name: string
  teacher: string
  room: string
  color: string
}

const SUBJECTS: Record<string, SubjectDef> = {
  chinese: { name: '语文', teacher: '王老师', room: '301 教室', color: PRESET_COLORS[3] },
  math: { name: '数学', teacher: '李老师', room: '301 教室', color: PRESET_COLORS[0] },
  english: { name: '英语', teacher: '陈老师', room: '301 教室', color: PRESET_COLORS[1] },
  physics: { name: '物理', teacher: '赵老师', room: '物理实验室', color: PRESET_COLORS[4] },
  chemistry: { name: '化学', teacher: '孙老师', room: '化学实验室', color: PRESET_COLORS[5] },
  history: { name: '历史', teacher: '周老师', room: '301 教室', color: PRESET_COLORS[2] },
  pe: { name: '体育', teacher: '吴老师', room: '操场', color: PRESET_COLORS[6] },
  music: { name: '音乐', teacher: '郑老师', room: '音乐教室', color: PRESET_COLORS[7] }
}

/** 周一至周五每天的课程顺序（对应 DEFAULT_PERIODS 的节次） */
const WEEK_PLAN: Record<number, string[]> = {
  1: ['chinese', 'math', 'english', 'physics', 'history', 'pe'],
  2: ['math', 'english', 'chinese', 'chemistry', 'music'],
  3: ['english', 'chinese', 'math', 'physics', 'chemistry', 'history'],
  4: ['chinese', 'math', 'history', 'english', 'pe'],
  5: ['math', 'chinese', 'english', 'chemistry', 'physics', 'music', 'history']
}

/** 首次启动时的示例课表，方便直接体验各种状态 */
export function createSampleSchedule(createId: () => string): ScheduleData {
  const lessons: Lesson[] = []
  for (const [day, plan] of Object.entries(WEEK_PLAN)) {
    plan.forEach((key, index) => {
      const subject = SUBJECTS[key]
      const period = DEFAULT_PERIODS[index]
      lessons.push({
        id: createId(),
        ...subject,
        weekday: Number(day) as Weekday,
        start: period.start,
        end: period.end,
        note: ''
      })
    })
  }
  return { semesterStart: null, lessons }
}
