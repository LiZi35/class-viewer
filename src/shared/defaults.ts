import type { AppSettings, Course, Lesson, ScheduleData, TimeSlot, Weekday } from './types'

export const DEFAULT_SETTINGS: Readonly<AppSettings> = Object.freeze({
  alwaysOnTop: true,
  opacity: 0.96,
  theme: 'light',
  widgetSize: 'compact',
  showTeacher: true,
  showNextLesson: true,
  showCountdown: true,
  autoLaunch: false,
  // OCR 默认使用系统内置引擎，无需联网与配置
  ocrEngine: 'system',
  ocrEndpoint: '',
  ocrApiKey: '',
  ocrLanguage: ''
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

/** 常见的中小学作息时间，用于“使用常用作息”快速创建时间表 */
export const DEFAULT_PERIODS: ReadonlyArray<{ start: string; end: string; name?: string }> = [
  { start: '08:00', end: '08:45' },
  { start: '08:55', end: '09:40' },
  { start: '10:00', end: '10:45' },
  { start: '10:55', end: '11:40' },
  { start: '14:00', end: '14:45' },
  { start: '14:55', end: '15:40' },
  { start: '15:50', end: '16:35' }
]

export function createDefaultTimeSlots(createId: () => string): TimeSlot[] {
  return DEFAULT_PERIODS.map((period, index) => ({
    id: createId(),
    name: period.name ?? `第 ${index + 1} 节`,
    start: period.start,
    end: period.end
  }))
}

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

function buildCourse(
  createId: () => string,
  def: SubjectDef,
  options: Partial<Omit<Course, 'id' | 'name' | 'teacher' | 'room' | 'color'>> = {}
): Course {
  return {
    id: createId(),
    name: def.name,
    teacher: def.teacher,
    room: def.room,
    color: def.color,
    note: '',
    autoExpandWhiteboard: false,
    ...options
  }
}

/** 首次启动时的示例课表，便于直接体验各种状态 */
export function createSampleSchedule(createId: () => string): ScheduleData {
  const timeSlots = createDefaultTimeSlots(createId)
  const courses = Object.entries(SUBJECTS).map(([, def]) => buildCourse(createId, def))
  // 内置一门“自习”课程，方便在课程表中直接选择
  courses.push(
    buildCourse(createId, { name: '自习', teacher: '', room: '', color: PRESET_COLORS[7] })
  )
  const courseBySubject = new Map(
    Object.entries(SUBJECTS).map(([key, def]) => [
      key,
      courses.find((course) => course.name === def.name)!
    ])
  )

  const lessons: Lesson[] = []
  for (const [day, plan] of Object.entries(WEEK_PLAN)) {
    plan.forEach((key, index) => {
      const course = courseBySubject.get(key)
      const slot = timeSlots[index]
      if (!course || !slot) return
      lessons.push({
        id: createId(),
        name: course.name,
        teacher: course.teacher,
        room: course.room,
        weekday: Number(day) as Weekday,
        start: slot.start,
        end: slot.end,
        color: course.color,
        note: course.note,
        slotId: slot.id,
        courseId: course.id
      })
    })
  }
  return { semesterStart: null, timeSlots, courses, lessons }
}
