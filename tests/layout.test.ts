import { describe, expect, it } from 'vitest'
import { computeWhiteboardBounds } from '@shared/layout'

describe('右半屏作业白板布局', () => {
  it('1920 宽工作区正好占用右侧一半，并占满工作区高度', () => {
    expect(computeWhiteboardBounds({ x: 0, y: 0, width: 1920, height: 1040 })).toEqual({
      x: 960,
      y: 0,
      width: 960,
      height: 1040
    })
  })

  it('工作区带顶部偏移或任务栏扣除时仍贴合右半屏', () => {
    const area = { x: 0, y: 32, width: 1600, height: 860 }
    const bounds = computeWhiteboardBounds(area)
    expect(bounds).toEqual({ x: 800, y: 32, width: 800, height: 860 })
    expect(bounds.x + bounds.width).toBe(area.x + area.width)
    expect(bounds.y + bounds.height).toBe(area.y + area.height)
  })

  it('奇数宽度不会丢像素：右半侧取剩余宽度', () => {
    const area = { x: 0, y: 0, width: 1365, height: 768 }
    const bounds = computeWhiteboardBounds(area)
    expect(bounds).toEqual({ x: 682, y: 0, width: 683, height: 768 })
    expect(bounds.x + bounds.width).toBe(area.width)
  })

  it('多显示器负坐标工作区同样从自身中线开始', () => {
    const area = { x: -1920, y: 40, width: 1920, height: 1040 }
    expect(computeWhiteboardBounds(area)).toEqual({
      x: -960,
      y: 40,
      width: 960,
      height: 1040
    })
  })
})
