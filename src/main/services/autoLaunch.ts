/**
 * 开机启动。使用 Electron 原生 app.setLoginItemSettings，无需第三方依赖。
 * 该 API 仅支持 Windows 与 macOS；开发模式下会把 electron.exe 注册为启动项，因此同样禁用。
 */
import { app } from 'electron'

export interface AutoLaunchSupport {
  supported: boolean
  reason: string | null
}

export function getAutoLaunchSupport(): AutoLaunchSupport {
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    return {
      supported: false,
      reason: '当前系统不支持由应用设置开机启动，请在桌面环境的“启动应用程序”中手动添加。'
    }
  }
  if (!app.isPackaged) {
    return { supported: false, reason: '开发模式下不可设置开机启动，请使用打包安装后的应用。' }
  }
  return { supported: true, reason: null }
}

/** 读取系统中实际的开机启动状态（用户可能在任务管理器中修改过） */
export function readAutoLaunch(): boolean | null {
  if (!getAutoLaunchSupport().supported) return null
  return app.getLoginItemSettings().openAtLogin
}

export function applyAutoLaunch(enabled: boolean): void {
  if (!getAutoLaunchSupport().supported) return
  app.setLoginItemSettings({ openAtLogin: enabled })
}
