/**
 * 挂件窗口位置计算（纯函数，不依赖 Electron，便于单元测试）。
 * 坐标均为 Electron 的 DIP 坐标。
 *
 * 尺寸常量与抽屉几何放在 shared/layout.ts，主进程与渲染进程共用，
 * 这里重新导出以保持既有调用方式。
 */
import type { Point, Rect, Size } from '../../shared/layout'
import { WIDGET_SIZES } from '../../shared/layout'

export { WIDGET_SIZES }
export type { Point, Rect, Size }

export interface DisplayLike {
  id: number
  workArea: Rect
}

/** 默认距工作区顶部的距离 */
export const TOP_GAP = 6

/** 至少需要有这么多像素落在某个显示器内，才认为保存的位置仍然可用 */
const MIN_VISIBLE = 48

/** 默认位置：主显示器工作区顶部水平居中 */
export function defaultPosition(primary: DisplayLike, size: Size): Point {
  const wa = primary.workArea
  return {
    x: Math.round(wa.x + (wa.width - size.width) / 2),
    y: wa.y + TOP_GAP
  }
}

function intersectionArea(a: Rect, b: Rect): { width: number; height: number; area: number } {
  const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
  const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
  return { width, height, area: width * height }
}

/** 把矩形完整地限制在工作区内（窗口比工作区大时贴左上角） */
export function clampToArea(pos: Point, size: Size, area: Rect): Point {
  const maxX = area.x + area.width - size.width
  const maxY = area.y + area.height - size.height
  return {
    x: Math.round(Math.max(area.x, Math.min(pos.x, maxX))),
    y: Math.round(Math.max(area.y, Math.min(pos.y, maxY)))
  }
}

/**
 * 计算挂件最终位置：
 * - 没有保存的位置 → 主显示器顶部居中；
 * - 保存的位置所在显示器已移除 / 分辨率变化导致基本不可见 → 回到主显示器顶部居中；
 * - 否则保持原位置，但限制在与其重叠最多的显示器工作区内，避免半截出屏。
 */
export function resolveWidgetPosition(
  saved: Point | null,
  size: Size,
  displays: readonly DisplayLike[],
  primary: DisplayLike
): Point {
  if (!saved) return defaultPosition(primary, size)

  const rect: Rect = { ...saved, ...size }
  let best: DisplayLike | null = null
  let bestArea = 0
  for (const d of displays) {
    const inter = intersectionArea(rect, d.workArea)
    if (inter.width >= MIN_VISIBLE && inter.height >= Math.min(MIN_VISIBLE, size.height / 2)) {
      if (inter.area > bestArea) {
        bestArea = inter.area
        best = d
      }
    }
  }
  if (!best) return defaultPosition(primary, size)
  return clampToArea(saved, size, best.workArea)
}

/** 尺寸档位变化时保持水平中心与顶部不变 */
export function resizeKeepingCenter(current: Rect, next: Size): Point {
  return {
    x: Math.round(current.x + (current.width - next.width) / 2),
    y: current.y
  }
}
