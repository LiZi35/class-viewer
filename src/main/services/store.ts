/**
 * 本地持久化与内存状态。
 * electron-store 负责原子写入 JSON 文件；本模块负责加载时校验、损坏数据兜底，
 * 并在数据变化时发出事件，由 index.ts 统一广播给各窗口并处理副作用。
 */
import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { app } from 'electron'
import Store from 'electron-store'
import type { AppSettings, ScheduleData, WhiteboardData } from '../../shared/types'
import {
  DEFAULT_SETTINGS,
  createDefaultTimeSlots,
  createSampleSchedule
} from '../../shared/defaults'
import {
  createEmptyWhiteboard,
  migrateLegacyWhiteboard,
  normalizeWhiteboard,
  type WhiteboardDataInput
} from '../../shared/whiteboard'
import { normalizeSchedule, sortSchedule } from '../../shared/structure'
import {
  legacyWhiteboardSchema,
  scheduleSchema,
  settingsSchema,
  whiteboardSchema
} from '../../shared/validation'
import type { Point } from '../windows/bounds'

interface PersistShape {
  schedule: ScheduleData
  settings: AppSettings
  whiteboard: WhiteboardData
  widgetPosition: Point | null
}

type StoreEvents = {
  schedule: [ScheduleData]
  settings: [next: AppSettings, prev: AppSettings]
  whiteboard: [WhiteboardData]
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

function emptySchedule(): ScheduleData {
  return {
    semesterStart: null,
    timeSlots: createDefaultTimeSlots(randomUUID),
    courses: [],
    lessons: []
  }
}

/** 旧项目名 classroom-timetable 的数据文件迁移到 class-viewer */
function migrateLegacyStoreFile(): void {
  const targetDir = app.getPath('userData')
  const target = join(targetDir, 'class-viewer.json')
  if (existsSync(target)) return
  const candidates = [
    join(targetDir, 'classroom-timetable.json'),
    join(app.getPath('appData'), 'classroom-timetable', 'classroom-timetable.json'),
    join(app.getPath('appData'), '课程表挂件', 'classroom-timetable.json')
  ]
  for (const source of candidates) {
    if (!existsSync(source)) continue
    try {
      mkdirSync(targetDir, { recursive: true })
      copyFileSync(source, target)
      console.info(`[store] 已将旧数据文件迁移到 ${target}`)
    } catch (error) {
      console.warn('[store] 旧数据文件迁移失败', error)
    }
    return
  }
}

export class AppStore extends EventEmitter<StoreEvents> {
  private readonly store: Store<PersistShape>
  private schedule: ScheduleData
  private settings: AppSettings
  private whiteboard: WhiteboardData

  constructor() {
    super()
    migrateLegacyStoreFile()
    this.store = new Store<PersistShape>({
      name: 'class-viewer',
      // 仅在对应键不存在（首次启动）时生效
      defaults: {
        schedule: createSampleSchedule(randomUUID),
        settings: { ...DEFAULT_SETTINGS },
        whiteboard: createEmptyWhiteboard(),
        widgetPosition: null
      },
      // 配置文件不是合法 JSON 时重置，保证教室电脑上程序始终能启动
      clearInvalidConfig: true
    })

    this.settings = sanitizeSettings(this.store.get('settings'))
    this.schedule = this.loadSchedule()
    this.whiteboard = this.loadWhiteboard(this.schedule.courses)
  }

  get path(): string {
    return this.store.path
  }

  private loadSchedule(): ScheduleData {
    const raw = this.store.get('schedule')
    const parsed = scheduleSchema.safeParse(raw)
    if (parsed.success) return sortSchedule(normalizeSchedule(parsed.data, randomUUID))

    // 数据结构损坏（例如手工编辑了配置文件）：备份原始内容后使用空课表，不静默丢弃
    const backup = join(dirname(this.store.path), `schedule-corrupted-${Date.now()}.json`)
    try {
      writeFileSync(backup, JSON.stringify(raw, null, 2), 'utf8')
      console.warn(`[store] 课程数据校验失败，已备份到 ${backup}`)
    } catch (error) {
      console.error('[store] 备份损坏数据失败', error)
    }
    const empty = emptySchedule()
    this.store.set('schedule', empty)
    return empty
  }

  private loadWhiteboard(courses: ScheduleData['courses']): WhiteboardData {
    const raw = this.store.get('whiteboard')
    const parsed = whiteboardSchema.safeParse(raw)
    if (parsed.success) return normalizeWhiteboard(parsed.data, courses)

    // 旧版白板是全局一份 { homework, strokes }，只保留手写内容并迁移到通用白板
    const legacy = legacyWhiteboardSchema.safeParse(raw)
    if (legacy.success) {
      const migrated = migrateLegacyWhiteboard(legacy.data, courses)
      this.store.set('whiteboard', migrated)
      console.info('[store] 已将旧版白板迁移为按课程保存的手写白板')
      return migrated
    }

    console.warn('[store] 白板数据校验失败，已重置为空白白板')
    const empty = createEmptyWhiteboard()
    this.store.set('whiteboard', empty)
    return empty
  }

  getSchedule(): ScheduleData {
    return this.schedule
  }

  setSchedule(next: ScheduleData): ScheduleData {
    this.schedule = sortSchedule(normalizeSchedule(next, randomUUID))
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

  getWhiteboard(): WhiteboardData {
    return this.whiteboard
  }

  setWhiteboard(next: WhiteboardDataInput): WhiteboardData {
    this.whiteboard = normalizeWhiteboard(next, this.schedule.courses)
    this.store.set('whiteboard', this.whiteboard)
    this.emit('whiteboard', this.whiteboard)
    return this.whiteboard
  }

  getWidgetPosition(): Point | null {
    return sanitizePosition(this.store.get('widgetPosition'))
  }

  setWidgetPosition(pos: Point | null): void {
    this.store.set('widgetPosition', pos)
  }
}
