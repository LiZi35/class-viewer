/**
 * 窗口布局常量与作业白板抽屉的几何计算（纯函数，不依赖 Electron / DOM）。
 * 主进程用它决定窗口大小与展开方向，渲染进程用它固定挂件卡片高度。
 */
import type { DrawerPlacement, WidgetSize } from './types'

export interface Point {
  x: number
  y: number
}
export interface Size {
  width: number
  height: number
}
export type Rect = Point & Size

/** 挂件各尺寸档位的窗口大小（包含卡片阴影所需的透明边距） */
export const WIDGET_SIZES: Record<WidgetSize, Size> = {
  compact: { width: 960, height: 76 },
  standard: { width: 1160, height: 92 },
  large: { width: 1420, height: 112 }
}

/** 抽屉目标高度：工作区高度的比例 */
export const DRAWER_HEIGHT_RATIO = 0.58
export const DRAWER_MIN_HEIGHT = 360
export const DRAWER_MAX_HEIGHT = 640

/** 抽屉展开方向的可用空间 */
export interface DrawerLayout {
  /** 向下展开（挂在挂件下方）或向上展开 */
  placement: DrawerPlacement
  /** 抽屉区域高度（不含挂件卡片） */
  drawerHeight: number
  /** 整个窗口应占用的矩形 */
  bounds: Rect
}

/** 根据工作区高度计算期望的抽屉高度 */
export function desiredDrawerHeight(workAreaHeight: number): number {
  const raw = Math.round(workAreaHeight * DRAWER_HEIGHT_RATIO)
  return Math.max(DRAWER_MIN_HEIGHT, Math.min(DRAWER_MAX_HEIGHT, raw))
}

/**
 * 计算抽屉展开后的窗口矩形。
 * 默认向下展开（挂件通常在屏幕顶部）；下方空间不足且上方更宽裕时改为向上展开。
 * 抽屉高度不超过可用空间，空间很小时照常展开，由内容滚动兜底。
 */
export function computeDrawerLayout(
  bar: Rect,
  workArea: Rect,
  desiredHeight = desiredDrawerHeight(workArea.height)
): DrawerLayout {
  const spaceBelow = Math.max(0, workArea.y + workArea.height - (bar.y + bar.height))
  const spaceAbove = Math.max(0, bar.y - workArea.y)
  const placement: DrawerPlacement =
    spaceBelow >= desiredHeight || spaceBelow >= spaceAbove ? 'down' : 'up'
  const available = placement === 'down' ? spaceBelow : spaceAbove
  const drawerHeight = Math.max(0, Math.min(desiredHeight, available))
  return {
    placement,
    drawerHeight,
    bounds: {
      x: bar.x,
      y: placement === 'down' ? bar.y : bar.y - drawerHeight,
      width: bar.width,
      height: bar.height + drawerHeight
    }
  }
}

/** 从整个窗口矩形反推出挂件卡片矩形（拖动位置以卡片为准） */
export function barFromWindow(bounds: Rect, barHeight: number, placement: DrawerPlacement): Rect {
  return {
    x: bounds.x,
    y: placement === 'up' ? bounds.y + (bounds.height - barHeight) : bounds.y,
    width: bounds.width,
    height: barHeight
  }
}
