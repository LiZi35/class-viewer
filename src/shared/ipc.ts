/**
 * 主进程 <-> 渲染进程通信契约。
 * preload 依据这里的接口实现 window.api，主进程依据同一套通道名注册处理函数，
 * 两侧共享类型，避免通道名与参数拼写不一致。
 */
import type { AppSettings, AppState, Lesson, LessonInput } from './types'

export const IPC = {
  getState: 'state:get',
  stateChanged: 'state:changed',
  systemResumed: 'system:resumed',
  managerNavigate: 'manager:navigate',

  saveLesson: 'schedule:save-lesson',
  deleteLesson: 'schedule:delete-lesson',
  setSemesterStart: 'schedule:set-semester-start',
  importSchedule: 'schedule:import',
  exportSchedule: 'schedule:export',
  loadSampleSchedule: 'schedule:load-sample',
  clearSchedule: 'schedule:clear',

  updateSettings: 'settings:update',
  resetSettings: 'settings:reset',

  openManager: 'window:open-manager',
  hideWidget: 'window:hide-widget'
} as const

/** 所有 invoke 调用统一返回该结构，渲染进程无需依赖异常跨进程传递 */
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string }

export const MANAGER_TABS = ['week', 'list', 'settings', 'data'] as const
export type ManagerTab = (typeof MANAGER_TABS)[number]

export type FileActionResult =
  { canceled: true } | { canceled: false; count: number; filePath: string }

export interface ElectronApi {
  getState(): Promise<IpcResult<AppState>>

  saveLesson(input: LessonInput): Promise<IpcResult<Lesson>>
  deleteLesson(id: string): Promise<IpcResult<void>>
  setSemesterStart(date: string | null): Promise<IpcResult<void>>
  importSchedule(): Promise<IpcResult<FileActionResult>>
  exportSchedule(): Promise<IpcResult<FileActionResult>>
  loadSampleSchedule(): Promise<IpcResult<void>>
  clearSchedule(): Promise<IpcResult<void>>

  updateSettings(patch: Partial<AppSettings>): Promise<IpcResult<AppSettings>>
  resetSettings(): Promise<IpcResult<AppSettings>>

  openManager(tab?: ManagerTab): Promise<IpcResult<void>>
  hideWidget(): Promise<IpcResult<void>>

  /** 订阅状态变化，返回取消订阅函数 */
  onStateChanged(listener: (state: AppState) => void): () => void
  /** 系统从休眠/锁屏恢复时触发，用于立即刷新时间 */
  onSystemResumed(listener: () => void): () => void
  /** 管理窗口已打开时，被要求切换到指定标签页 */
  onManagerNavigate(listener: (tab: ManagerTab) => void): () => void
}
