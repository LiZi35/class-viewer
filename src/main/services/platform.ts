/**
 * 平台能力检测：用于降级处理与在设置页中向用户说明。
 */
export interface WindowPositioning {
  supported: boolean
  reason: string | null
}

/** 是否以原生 Wayland 方式运行（此时无法设置 / 读取窗口位置，置顶也由合成器决定） */
export function isNativeWayland(): boolean {
  return (
    process.platform === 'linux' &&
    Boolean(process.env['WAYLAND_DISPLAY']) &&
    process.env['CLASSROOM_TIMETABLE_X11'] !== '1'
  )
}

export function getWindowPositioning(): WindowPositioning {
  if (isNativeWayland()) {
    return {
      supported: false,
      reason:
        'Wayland 桌面不允许应用自行设置窗口位置和置顶，挂件位置由桌面环境决定。可在 KDE“窗口规则”中设置位置与“保持在其他窗口之上”，或设置环境变量 CLASSROOM_TIMETABLE_X11=1 后启动以使用 XWayland。'
    }
  }
  return { supported: true, reason: null }
}
