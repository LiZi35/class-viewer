import { describe, expect, it } from 'vitest'
import {
  WIDGET_SIZES,
  barFromWindow,
  computeDrawerLayout,
  desiredDrawerHeight
} from '@shared/layout'

const area = { x: 0, y: 0, width: 1920, height: 1040 }
const bar = { x: 100, y: 6, width: WIDGET_SIZES.compact.width, height: WIDGET_SIZES.compact.height }

describe('作业白板抽屉布局', () => {
  it('默认向下展开，高度取工作区比例并限制在上下限内', () => {
    expect(desiredDrawerHeight(1040)).toBe(Math.round(1040 * 0.58))
    expect(desiredDrawerHeight(400)).toBe(360)
    expect(desiredDrawerHeight(4000)).toBe(640)

    const layout = computeDrawerLayout(bar, area)
    expect(layout.placement).toBe('down')
    expect(layout.drawerHeight).toBe(desiredDrawerHeight(area.height))
    expect(layout.bounds).toEqual({
      x: bar.x,
      y: bar.y,
      width: bar.width,
      height: bar.height + layout.drawerHeight
    })
  })

  it('下方空间不足且上方更宽裕时改为向上展开', () => {
    const bottomBar = { ...bar, y: area.height - 100 }
    const layout = computeDrawerLayout(bottomBar, area)
    expect(layout.placement).toBe('up')
    expect(layout.drawerHeight).toBe(desiredDrawerHeight(area.height))
    expect(layout.bounds.y).toBe(bottomBar.y - layout.drawerHeight)
    expect(layout.bounds.y + layout.bounds.height).toBe(bottomBar.y + bottomBar.height)
  })

  it('抽屉高度不会超过可用空间', () => {
    const smallArea = { x: 0, y: 0, width: 1280, height: 400 }
    const layout = computeDrawerLayout({ ...bar, width: 900 }, smallArea)
    expect(layout.placement).toBe('down')
    expect(layout.drawerHeight).toBe(smallArea.height - (bar.y + bar.height))
    expect(layout.bounds.height).toBe(smallArea.height - bar.y)
  })

  it('按展开方向从窗口矩形反推挂件卡片位置', () => {
    const down = barFromWindow({ x: 10, y: 100, width: 960, height: 300 }, 76, 'down')
    expect(down).toEqual({ x: 10, y: 100, width: 960, height: 76 })
    const up = barFromWindow({ x: 10, y: 100, width: 960, height: 300 }, 76, 'up')
    expect(up).toEqual({ x: 10, y: 324, width: 960, height: 76 })
  })
})
