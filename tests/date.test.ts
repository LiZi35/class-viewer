import { describe, expect, it } from 'vitest'
import { formatDuration, getTeachingWeek, relativeDayLabel } from '@renderer/utils/date'
import { at } from './helpers'

describe('getTeachingWeek', () => {
  it('未配置学期时返回 null', () => {
    expect(getTeachingWeek(null, at('mon', '08:00'))).toBeNull()
  })

  it('学期开始所在周为第 1 周，周一为每周第一天', () => {
    // 2026-08-31 为周一，2026-09-02 为周三
    expect(getTeachingWeek('2026-09-02', at('mon', '08:00'))).toBe(13)
    expect(getTeachingWeek('2026-08-31', at('sun', '23:59'))).toBe(13)
    expect(getTeachingWeek('2026-11-23', at('mon', '00:00'))).toBe(1)
    expect(getTeachingWeek('2026-11-26', at('mon', '00:00'))).toBe(1)
  })

  it('尚未开学或日期非法时返回 null', () => {
    expect(getTeachingWeek('2026-12-07', at('mon', '08:00'))).toBeNull()
    expect(getTeachingWeek('invalid', at('mon', '08:00'))).toBeNull()
  })
})

describe('formatDuration', () => {
  it('不足 1 小时显示 mm:ss', () => {
    expect(formatDuration(0)).toBe('00:00')
    expect(formatDuration(65_000)).toBe('01:05')
    expect(formatDuration(59 * 60_000 + 59_000)).toBe('59:59')
  })
  it('超过 1 小时、1 天的格式', () => {
    expect(formatDuration(3600_000 + 5 * 60_000)).toBe('1 小时 05 分')
    expect(formatDuration(26 * 3600_000)).toBe('1 天 2 小时')
  })
  it('不足一秒的部分向上取整，与时钟显示保持一致', () => {
    expect(formatDuration(599_900)).toBe('10:00')
    expect(formatDuration(1)).toBe('00:01')
    expect(formatDuration(3_599_500)).toBe('1 小时 00 分')
  })
  it('负数按 0 处理', () => {
    expect(formatDuration(-5000)).toBe('00:00')
  })
})

describe('relativeDayLabel', () => {
  it('今天 / 明天 / 后天 / 本周 / 下周', () => {
    const now = at('mon', '12:00')
    expect(relativeDayLabel(at('mon', '08:00'), now)).toBe('今天')
    expect(relativeDayLabel(at('tue', '08:00'), now)).toBe('明天')
    expect(relativeDayLabel(at('wed', '08:00'), now)).toBe('后天')
    expect(relativeDayLabel(at('fri', '08:00'), now)).toBe('周五')
    expect(relativeDayLabel(at('mon', '08:00').add(7, 'day'), now)).toBe('下周一')
  })
})
