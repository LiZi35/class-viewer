/**
 * "HH:mm" 时刻字符串的解析。
 * 这里只做格式与分钟数换算（不涉及日期运算），日期运算统一交给 dayjs。
 */

export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

export function isTimeString(value: unknown): value is string {
  return typeof value === 'string' && TIME_PATTERN.test(value)
}

/** "08:05" -> 485。调用方需保证格式合法 */
export function timeToMinutes(time: string): number {
  const [h, m] = time.split(':')
  return Number(h) * 60 + Number(m)
}
