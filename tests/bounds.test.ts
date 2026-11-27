import { describe, expect, it } from 'vitest'
import {
  TOP_GAP,
  WIDGET_SIZES,
  defaultPosition,
  resizeKeepingCenter,
  resolveWidgetPosition,
  type DisplayLike
} from '../src/main/windows/bounds'

const primary: DisplayLike = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }
const second: DisplayLike = { id: 2, workArea: { x: 1920, y: 0, width: 1280, height: 1024 } }
const size = WIDGET_SIZES.compact

describe('挂件窗口位置', () => {
  it('默认位于主显示器顶部水平居中', () => {
    expect(defaultPosition(primary, size)).toEqual({ x: (1920 - size.width) / 2, y: TOP_GAP })
    expect(resolveWidgetPosition(null, size, [primary], primary)).toEqual(
      defaultPosition(primary, size)
    )
  })

  it('保存的位置仍可见时保持不变', () => {
    expect(resolveWidgetPosition({ x: 100, y: 200 }, size, [primary], primary)).toEqual({
      x: 100,
      y: 200
    })
    expect(resolveWidgetPosition({ x: 2000, y: 10 }, size, [primary, second], primary)).toEqual({
      x: 2000,
      y: 10
    })
  })

  it('部分超出屏幕时拉回工作区内', () => {
    expect(resolveWidgetPosition({ x: 1700, y: -20 }, size, [primary], primary)).toEqual({
      x: 1920 - size.width,
      y: 0
    })
  })

  it('所在显示器被移除后回到主显示器顶部居中', () => {
    expect(resolveWidgetPosition({ x: 2200, y: 10 }, size, [primary], primary)).toEqual(
      defaultPosition(primary, size)
    )
  })

  it('分辨率变小时不会停留在屏幕外', () => {
    const small: DisplayLike = { id: 1, workArea: { x: 0, y: 0, width: 1280, height: 680 } }
    expect(resolveWidgetPosition({ x: 1500, y: 900 }, size, [small], small)).toEqual(
      defaultPosition(small, size)
    )
  })

  it('切换尺寸时保持水平中心', () => {
    const pos = resizeKeepingCenter({ x: 580, y: 6, ...WIDGET_SIZES.compact }, WIDGET_SIZES.large)
    expect(pos.x + WIDGET_SIZES.large.width / 2).toBe(580 + WIDGET_SIZES.compact.width / 2)
    expect(pos.y).toBe(6)
  })
})
