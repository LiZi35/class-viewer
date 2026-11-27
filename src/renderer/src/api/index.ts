/**
 * 对 preload 暴露的 window.api 的薄封装：
 * - 把 IpcResult 转换为 Promise 的 resolve / reject，业务代码直接 try/catch；
 * - 发送前把 Vue 响应式代理转为普通对象（代理对象无法被 IPC 结构化克隆）。
 */
import type { ElectronApi, IpcResult } from '@shared/ipc'

export function getApi(): ElectronApi {
  if (!window.api) throw new Error('未检测到桌面端接口，请通过 Electron 启动本应用')
  return window.api
}

export async function unwrap<T>(pending: Promise<IpcResult<T>>): Promise<T> {
  const result = await pending
  if (!result.ok) throw new Error(result.error)
  return result.data
}

/** 深拷贝为可结构化克隆的普通数据 */
export function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
