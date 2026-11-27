/**
 * 本地持久化与内存状态。
 * electron-store 负责原子写入 JSON 文件；本模块负责加载时校验、损坏数据兜底，
 * 并在数据变化时发出事件，由 index.ts 统一广播给各窗口并处理副作用。
 */
import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import Store from 'electron-store'
import type { AppSettings, ScheduleData } from '../../shared/types'
import { DEFAULT_SETTINGS, createSampleSchedule } from '../../shared/defaults'
import { scheduleSchema, settingsSchema } from '../../shared/validation'
import { timeToMinutes } from '../../shared/time'
import type { Point } from '../windows/bounds'

interface PersistShape {
  schedule: ScheduleData
  settings: AppSettings
  widgetPosition: Point | null
}

type StoreEvents = {
  schedule: [ScheduleData]
  settings: [next: AppSettings, prev: AppSettings]
}

/** 统一排序：先按星期，再按开始时间，方便查看导出文件 */
function sortLessons(schedule: ScheduleData): ScheduleData {
  const lessons = [...schedule.lessons].sort(
    (a, b) => a.weekday - b.weekday || timeToMinutes(a.start) - timeToMinutes(b.start)
  )
  return { ...schedule, lessons }
}

/** 逐字段校验设置，非法或缺失的字段回落到默认值，避免单个字段损坏导致全部设置丢失 */
function sanitizeSettings(raw: unknown): AppSettings {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const result: Record<string, unknown> = { ...DEFAULT_SETTINGS }
  for (const key of Object.keys(settingsSchema.shape) as Array<keyof AppSettings>) {
    const parsed = settingsSchema.shape[key].safeParse(source[key])
    if (parsed.success) result[key] = parsed.data
  }
  return result as unknown as AppSettings
}

function sanitizePosition(raw: unknown): Point | null {
  if (!raw || typeof raw !== 'object') return null
  const { x, y } = raw as Record<string, unknown>
  return Number.isFinite(x) && Number.isFinite(y) ? { x: x as number, y: y as number } : null
}

export class AppStore extends EventEmitter<StoreEvents> {
  private readonly store: Store<PersistShape>
  private schedule: ScheduleData
  private settings: AppSettings

  constructor() {
    super()
    this.store = new Store<PersistShape>({
      name: 'classroom-timetable',
      // 仅在对应键不存在（首次启动）时生效
      defaults: {
        schedule: createSampleSchedule(randomUUID),
        settings: { ...DEFAULT_SETTINGS },
        widgetPosition: null
      },
      // 配置文件不是合法 JSON 时重置，保证教室电脑上程序始终能启动
      clearInvalidConfig: true
    })

    this.settings = sanitizeSettings(this.store.get('settings'))
    this.schedule = this.loadSchedule()
  }

  get path(): string {
    return this.store.path
  }

  private loadSchedule(): ScheduleData {
    const raw = this.store.get('schedule')
    const parsed = scheduleSchema.safeParse(raw)
    if (parsed.success) return sortLessons(parsed.data)

    // 数据结构损坏（例如手工编辑了配置文件）：备份原始内容后使用空课表，不静默丢弃
    const backup = join(dirname(this.store.path), `schedule-corrupted-${Date.now()}.json`)
    try {
      writeFileSync(backup, JSON.stringify(raw, null, 2), 'utf8')
      console.warn(`[store] 课程数据校验失败，已备份到 ${backup}`)
    } catch (error) {
      console.error('[store] 备份损坏数据失败', error)
    }
    const empty: ScheduleData = { semesterStart: null, lessons: [] }
    this.store.set('schedule', empty)
    return empty
  }

  getSchedule(): ScheduleData {
    return this.schedule
  }

  setSchedule(next: ScheduleData): ScheduleData {
    this.schedule = sortLessons(next)
    this.store.set('schedule', this.schedule)
    this.emit('schedule', this.schedule)
    return this.schedule
  }

  getSettings(): AppSettings {
    return this.settings
  }

  setSettings(next: AppSettings): AppSettings {
    const prev = this.settings
    this.settings = { ...next }
    this.store.set('settings', this.settings)
    this.emit('settings', this.settings, prev)
    return this.settings
  }

  getWidgetPosition(): Point | null {
    return sanitizePosition(this.store.get('widgetPosition'))
  }

  setWidgetPosition(pos: Point | null): void {
    this.store.set('widgetPosition', pos)
  }
}
