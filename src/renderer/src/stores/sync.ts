/**
 * 从主进程拉取初始状态，并订阅之后的状态广播。
 * 挂件与管理窗口各有一个 Pinia 实例，通过这里保持一致：在管理窗口修改课程，挂件立即更新。
 */
import type { AppState } from '@shared/types'
import { getApi, unwrap } from '@renderer/api'
import { useScheduleStore } from './schedule'
import { useSettingsStore } from './settings'
import { useWhiteboardStore } from './whiteboard'

export async function connectAppState(): Promise<() => void> {
  const schedule = useScheduleStore()
  const settings = useSettingsStore()
  const whiteboard = useWhiteboardStore()
  const apply = (state: AppState): void => {
    schedule.hydrate(state.schedule)
    settings.hydrate(state.settings, state.runtime)
    if (state.whiteboard) whiteboard.hydrate(state.whiteboard)
  }
  const api = getApi()
  const unsubscribe = api.onStateChanged(apply)
  apply(await unwrap(api.getState()))
  return unsubscribe
}
