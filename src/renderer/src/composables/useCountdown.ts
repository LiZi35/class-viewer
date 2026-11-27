import { computed, toValue, type ComputedRef, type MaybeRefOrGetter } from 'vue'
import { formatDuration } from '@renderer/utils/date'
import { useClock } from './useClock'

/**
 * 距目标时间的倒计时。每次都用「目标时间 - 当前真实时间」计算，不做递减累计。
 * @param target 目标时间戳（毫秒），为 null 时返回空
 */
export function useCountdown(target: MaybeRefOrGetter<number | null | undefined>): {
  remainingMs: ComputedRef<number | null>
  text: ComputedRef<string>
} {
  const now = useClock()
  const remainingMs = computed(() => {
    const t = toValue(target)
    return t == null ? null : Math.max(0, t - now.value)
  })
  const text = computed(() => (remainingMs.value == null ? '' : formatDuration(remainingMs.value)))
  return { remainingMs, text }
}
