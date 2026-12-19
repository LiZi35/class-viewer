/**
 * 窗口布局常量与作业白板窗口的几何计算（纯函数，不依赖 Electron / DOM）。
 * 挂件保持贴近屏幕顶部的小条，桌面白板则是停靠在屏幕右半侧的独立窗口。
 */
import type { WidgetSize } from './types'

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

/**
 * 作业白板窗口的工作区矩形：严格占用指定工作区的右半侧。
 * 用左半宽度向下取整、右半宽度取剩余值，奇数宽度下两半相加仍与工作区完全一致。
 * 多显示器时 workArea 可能带负坐标，直接基于它的 x/y 计算即可。
 */
export function computeWhiteboardBounds(workArea: Rect): Rect {
  const leftWidth = Math.floor(workArea.width / 2)
  return {
    x: workArea.x + leftWidth,
    y: workArea.y,
    width: workArea.width - leftWidth,
    height: workArea.height
  }
}
