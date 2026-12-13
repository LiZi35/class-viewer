/**
 * preload：通过 contextBridge 只暴露有限、类型化的 API，渲染进程无法接触 ipcRenderer 或 Node.js。
 * 运行在沙箱中，只能依赖 electron 模块；shared/ipc 中的常量会被打包进本文件。
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type ElectronApi, type ManagerTab } from '../shared/ipc'
import type { AppState, HomeworkDrawerState } from '../shared/types'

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
  saveTimeSlot: (input) => ipcRenderer.invoke(IPC.saveTimeSlot, input),
  deleteTimeSlot: (id) => ipcRenderer.invoke(IPC.deleteTimeSlot, id),
  saveCourse: (input) => ipcRenderer.invoke(IPC.saveCourse, input),
  deleteCourse: (id) => ipcRenderer.invoke(IPC.deleteCourse, id),
  saveScheduleEntry: (input) => ipcRenderer.invoke(IPC.saveScheduleEntry, input),
  deleteScheduleEntry: (id) => ipcRenderer.invoke(IPC.deleteScheduleEntry, id),
  setSemesterStart: (date) => ipcRenderer.invoke(IPC.setSemesterStart, date),
  importSchedule: () => ipcRenderer.invoke(IPC.importSchedule),
  exportSchedule: () => ipcRenderer.invoke(IPC.exportSchedule),
  loadSampleSchedule: () => ipcRenderer.invoke(IPC.loadSampleSchedule),
  clearSchedule: () => ipcRenderer.invoke(IPC.clearSchedule),

  saveWhiteboard: (data) => ipcRenderer.invoke(IPC.saveWhiteboard, data),

  openHomeworkDrawer: (courseId) => ipcRenderer.invoke(IPC.openHomeworkDrawer, courseId ?? null),
  closeHomeworkDrawer: () => ipcRenderer.invoke(IPC.closeHomeworkDrawer),
  toggleHomeworkDrawer: (courseId) =>
    ipcRenderer.invoke(IPC.toggleHomeworkDrawer, courseId ?? null),
  getHomeworkDrawerState: () => ipcRenderer.invoke(IPC.getHomeworkDrawerState),
  onHomeworkDrawerChanged: (listener) =>
    subscribe<[HomeworkDrawerState]>(IPC.homeworkDrawerChanged, listener),

  ocrRecognizeImage: (imageDataUrl) => ipcRenderer.invoke(IPC.ocrRecognizeImage, imageDataUrl),
  ocrRecognizeBoard: (request) => ipcRenderer.invoke(IPC.ocrRecognizeBoard, request),
  ocrRecognizeFile: () => ipcRenderer.invoke(IPC.ocrRecognizeFile),
  ocrRecognizeClipboard: () => ipcRenderer.invoke(IPC.ocrRecognizeClipboard),
  refreshOcr: () => ipcRenderer.invoke(IPC.ocrRefresh),
  copyText: (text) => ipcRenderer.invoke(IPC.copyText, text),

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
