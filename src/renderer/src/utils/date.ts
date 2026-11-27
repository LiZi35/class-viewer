/**
 * dayjs 统一配置与日期/时长格式化工具。所有日期计算都基于 dayjs，不手写日历逻辑。
 */
import dayjs, { type Dayjs } from 'dayjs'
import isoWeek from 'dayjs/plugin/isoWeek'
import duration from 'dayjs/plugin/duration'
import 'dayjs/locale/zh-cn'
import type { Weekday } from '@shared/types'
import { WEEKDAY_LABELS } from '@shared/types'

dayjs.extend(isoWeek)
dayjs.extend(duration)
dayjs.locale('zh-cn')

export { dayjs }
export type { Dayjs }

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** 当天的指定时刻，例如 atTime(今天, '08:00') */
export function atTime(day: Dayjs, time: string): Dayjs {
  const [h, m] = time.split(':').map(Number)
  return day.startOf('day').hour(h).minute(m).second(0).millisecond(0)
}

export function getWeekday(date: Dayjs): Weekday {
  return date.isoWeekday() as Weekday
}

export function weekdayLabel(weekday: Weekday): string {
  return WEEKDAY_LABELS[weekday]
}

/**
 * 当前教学周：学期开始日期所在周为第 1 周（周一为每周第一天）。
 * 未配置学期或尚未开学时返回 null。
 */
export function getTeachingWeek(semesterStart: string | null, now: Dayjs): number | null {
  if (!semesterStart) return null
  const start = dayjs(semesterStart)
  if (!start.isValid()) return null
  // 使用四舍五入而不是 diff('week')，避免夏令时导致的 23/25 小时日偏差
  const weeks = Math.round(now.startOf('isoWeek').diff(start.startOf('isoWeek')) / WEEK_MS) + 1
  return weeks >= 1 ? weeks : null
}

/**
 * 倒计时文本：
 * - 不足 1 小时：mm:ss（课堂上最常用，精确到秒）
 * - 不足 1 天：H 小时 mm 分
 * - 更久：N 天 H 小时
 */
export function formatDuration(ms: number): string {
  // 向上取整到秒：时钟显示 08:45:00 时，距 08:55 的倒计时应为 10:00 而不是 09:59，
  // 只有真正到点时才显示 00:00，与状态切换时刻一致
  const d = dayjs.duration(Math.ceil(Math.max(0, ms) / 1000) * 1000)
  const totalHours = Math.floor(d.asHours())
  if (totalHours < 1) return d.format('mm:ss')
  if (totalHours < 24) return `${totalHours} 小时 ${d.format('mm')} 分`
  return `${Math.floor(d.asDays())} 天 ${d.hours()} 小时`
}

/** 相对日期描述：今天 / 明天 / 后天 / 下周一 等 */
export function relativeDayLabel(target: Dayjs, now: Dayjs): string {
  const diff = target.startOf('day').diff(now.startOf('day'), 'day')
  if (diff === 0) return '今天'
  if (diff === 1) return '明天'
  if (diff === 2) return '后天'
  const label = weekdayLabel(getWeekday(target))
  return target.isoWeek() === now.isoWeek() && target.isoWeekYear() === now.isoWeekYear()
    ? label
    : `下${label}`
}
