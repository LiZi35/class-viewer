/**
 * 全局共享的“当前时间”。
 *
 * - 每次触发都重新读取 Date.now()，而不是在上一次的值上累加，
 *   因此定时器漂移、系统时间被修改、休眠唤醒都不会造成误差；
 * - 定时器对齐到整秒，保证时钟与倒计时在秒切换时同步跳动；
 * - 页面重新可见、系统唤醒时立即刷新。
 */
import { onScopeDispose, readonly, shallowRef, type Ref } from 'vue'

const now = shallowRef(Date.now())
let timer: ReturnType<typeof setTimeout> | null = null
let subscribers = 0
let unsubscribeResume: (() => void) | null = null

function tick(): void {
  now.value = Date.now()
  // 对齐到下一个整秒，额外 15ms 余量避免在 999ms 处提前触发
  timer = setTimeout(tick, 1000 - (now.value % 1000) + 15)
}

function onVisibility(): void {
  if (document.visibilityState === 'visible') refreshClock()
}

/** 立即刷新当前时间并重新对齐定时器 */
export function refreshClock(): void {
  if (timer) clearTimeout(timer)
  tick()
}

function start(): void {
  refreshClock()
  document.addEventListener('visibilitychange', onVisibility)
  unsubscribeResume = window.api?.onSystemResumed(refreshClock) ?? null
}

function stop(): void {
  if (timer) clearTimeout(timer)
  timer = null
  document.removeEventListener('visibilitychange', onVisibility)
  unsubscribeResume?.()
  unsubscribeResume = null
}

/** 获取当前时间（毫秒时间戳）。在组件 setup 中调用，组件卸载时自动释放 */
export function useClock(): Readonly<Ref<number>> {
  if (subscribers++ === 0) start()
  onScopeDispose(() => {
    if (--subscribers === 0) stop()
  })
  return readonly(now)
}
