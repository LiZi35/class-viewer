/**
 * 主进程业务规则测试：模拟 electron 模块与存储，验证课程增删改、冲突拒绝与设置校验。
 */
import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppSettings, ScheduleData } from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { lesson } from './helpers'

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getVersion: () => '1.0.0',
    getLoginItemSettings: () => ({ openAtLogin: false }),
    setLoginItemSettings: vi.fn()
  },
  BrowserWindow: { getAllWindows: () => [] }
}))

const { AppController } = await import('../src/main/controller')

class FakeStore extends EventEmitter {
  path = '/tmp/test.json'
  schedule: ScheduleData = { semesterStart: null, lessons: [] }
  settings: AppSettings = { ...DEFAULT_SETTINGS }
  getSchedule(): ScheduleData {
    return this.schedule
  }
  setSchedule(next: ScheduleData): ScheduleData {
    this.schedule = next
    this.emit('schedule', next)
    return next
  }
  getSettings(): AppSettings {
    return this.settings
  }
  setSettings(next: AppSettings): AppSettings {
    const prev = this.settings
    this.settings = next
    this.emit('settings', next, prev)
    return next
  }
}

function setup(): { store: FakeStore; ctrl: InstanceType<typeof AppController> } {
  const store = new FakeStore()
  store.schedule = {
    semesterStart: null,
    lessons: [lesson(1, '08:00', '08:45', '数学', { id: 'm' })]
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ctrl = new AppController(store as any)
  return { store, ctrl }
}

const input = {
  name: '英语',
  teacher: '',
  room: '',
  weekday: 1 as const,
  start: '08:45',
  end: '09:30',
  color: '#000000',
  note: ''
}

describe('AppController', () => {
  let ctx: ReturnType<typeof setup>
  beforeEach(() => {
    ctx = setup()
  })

  it('新增课程会生成 id 并保存；连堂不算冲突', () => {
    const saved = ctx.ctrl.saveLesson(input)
    expect(saved.id).toBeTruthy()
    expect(ctx.store.schedule.lessons).toHaveLength(2)
  })

  it('时间冲突时拒绝保存且原数据不变', () => {
    const before = ctx.store.schedule
    expect(() => ctx.ctrl.saveLesson({ ...input, start: '08:30' })).toThrow(/时间冲突/)
    expect(ctx.store.schedule).toBe(before)
  })

  it('编辑课程时不与自身冲突', () => {
    const edited = ctx.ctrl.saveLesson({
      ...input,
      id: 'm',
      name: '高等数学',
      start: '08:00',
      end: '08:50'
    })
    expect(edited.id).toBe('m')
    expect(ctx.store.schedule.lessons).toEqual([
      expect.objectContaining({ id: 'm', name: '高等数学' })
    ])
  })

  it('编辑或删除不存在的课程报错', () => {
    expect(() => ctx.ctrl.saveLesson({ ...input, id: 'missing' })).toThrow(/不存在/)
    expect(() => ctx.ctrl.deleteLesson('missing')).toThrow(/不存在/)
    ctx.ctrl.deleteLesson('m')
    expect(ctx.store.schedule.lessons).toHaveLength(0)
  })

  it('载入示例数据时保留学期开始日期；清空只清课程', () => {
    ctx.ctrl.setSemesterStart('2026-09-01')
    ctx.ctrl.loadSampleSchedule()
    expect(ctx.store.schedule.lessons.length).toBeGreaterThan(10)
    expect(ctx.store.schedule.semesterStart).toBe('2026-09-01')
    ctx.ctrl.clearSchedule()
    expect(ctx.store.schedule).toEqual({ semesterStart: '2026-09-01', lessons: [] })
  })

  it('设置修改后触发窗口副作用', () => {
    const widget = { applyAlwaysOnTop: vi.fn(), applySize: vi.fn() }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ctx.ctrl.widget = widget as any
    ctx.ctrl.updateSettings({ alwaysOnTop: false, widgetSize: 'large' })
    expect(widget.applyAlwaysOnTop).toHaveBeenCalledWith(false)
    expect(widget.applySize).toHaveBeenCalledWith('large')
  })

  it('不支持开机启动的环境下拒绝开启，并给出原因', () => {
    expect(() => ctx.ctrl.updateSettings({ autoLaunch: true })).toThrow(/开机启动|不支持/)
    expect(ctx.store.settings.autoLaunch).toBe(false)
  })

  it('恢复默认设置', () => {
    ctx.ctrl.updateSettings({ theme: 'light', opacity: 0.5 })
    ctx.ctrl.resetSettings()
    expect(ctx.store.settings).toEqual(DEFAULT_SETTINGS)
  })
})
