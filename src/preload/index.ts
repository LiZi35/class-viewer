/**
 * preload：通过 contextBridge 只暴露有限、类型化的 API，渲染进程无法接触 ipcRenderer 或 Node.js。
 * 运行在沙箱中，只能依赖 electron 模块；shared/ipc 中的常量会被打包进本文件。
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type ElectronApi, type ManagerTab } from '../shared/ipc'
import type { AppState } from '../shared/types'

function subscribe<T extends unknown[]>(
  channel: string,
  listener: (...args: T) => void
): () => void {
  const wrapped = (_event: IpcRendererEvent, ...args: unknown[]): void => listener(...(args as T))
  ipcRenderer.on(channel, wrapped)
  return () => ipcRenderer.removeListener(channel, wrapped)
}

const api: ElectronApi = {
  getState: () => ipcRenderer.invoke(IPC.getState),

  saveLesson: (input) => ipcRenderer.invoke(IPC.saveLesson, input),
  deleteLesson: (id) => ipcRenderer.invoke(IPC.deleteLesson, id),
  setSemesterStart: (date) => ipcRenderer.invoke(IPC.setSemesterStart, date),
  importSchedule: () => ipcRenderer.invoke(IPC.importSchedule),
  exportSchedule: () => ipcRenderer.invoke(IPC.exportSchedule),
  loadSampleSchedule: () => ipcRenderer.invoke(IPC.loadSampleSchedule),
  clearSchedule: () => ipcRenderer.invoke(IPC.clearSchedule),

  updateSettings: (patch) => ipcRenderer.invoke(IPC.updateSettings, patch),
  resetSettings: () => ipcRenderer.invoke(IPC.resetSettings),

  openManager: (tab) =>
    tab === undefined
      ? ipcRenderer.invoke(IPC.openManager)
      : ipcRenderer.invoke(IPC.openManager, tab),
  hideWidget: () => ipcRenderer.invoke(IPC.hideWidget),

  onStateChanged: (listener) => subscribe<[AppState]>(IPC.stateChanged, listener),
  onSystemResumed: (listener) => subscribe<[]>(IPC.systemResumed, listener),
  onManagerNavigate: (listener) => subscribe<[ManagerTab]>(IPC.managerNavigate, listener)
}

contextBridge.exposeInMainWorld('api', api)
