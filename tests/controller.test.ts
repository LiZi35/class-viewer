/**
 * 主进程业务规则测试：模拟 electron 模块与存储，验证课程增删改、冲突拒绝与设置校验。
 */
import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AppSettings,
  Course,
  HomeworkDrawerState,
  ScheduleData,
  TimeSlot,
  WhiteboardData
} from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { createEmptyWhiteboard } from '@shared/whiteboard'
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
  schedule: ScheduleData = { semesterStart: null, timeSlots: [], courses: [], lessons: [] }
  settings: AppSettings = { ...DEFAULT_SETTINGS }
  whiteboard: WhiteboardData = createEmptyWhiteboard()
  getSchedule(): ScheduleData {
    return this.schedule
  }
  getWhiteboard(): WhiteboardData {
    return this.whiteboard
  }
  setWhiteboard(next: WhiteboardData): WhiteboardData {
    this.whiteboard = next
    this.emit('whiteboard', next)
    return next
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
    timeSlots: [],
    courses: [],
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

/** 模拟挂件窗口：自动展示只在挂件可见时触发，定位锚点取挂件卡片矩形 */
function fakeWidget(): {
  isVisible: boolean
  barBounds: { x: number; y: number; width: number; height: number }
  show: ReturnType<typeof vi.fn>
  hide: ReturnType<typeof vi.fn>
} {
  return {
    isVisible: true,
    barBounds: { x: 100, y: 6, width: 960, height: 76 },
    show: vi.fn(),
    hide: vi.fn()
  }
}

/** 模拟独立右半屏白板窗口，记录打开/收起与当前状态 */
function fakeWhiteboard(): {
  state: HomeworkDrawerState
  open: ReturnType<typeof vi.fn>
  close: ReturnType<typeof vi.fn>
  applyAlwaysOnTop: ReturnType<typeof vi.fn>
  applyTheme: ReturnType<typeof vi.fn>
} {
  const board = {
    state: { open: false, courseId: null, auto: false } as HomeworkDrawerState,
    open: vi.fn((courseId: string | null, auto = false) => {
      board.state = { open: true, courseId, auto }
    }),
    close: vi.fn(() => {
      board.state = { open: false, courseId: null, auto: false }
    }),
    applyAlwaysOnTop: vi.fn(),
    applyTheme: vi.fn()
  }
  return board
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
    expect(ctx.store.schedule.semesterStart).toBe('2026-09-01')
    expect(ctx.store.schedule.lessons).toEqual([])
    expect(ctx.store.schedule.courses.length).toBeGreaterThan(0)
    expect(ctx.store.schedule.timeSlots.length).toBeGreaterThan(0)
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

describe('时间表 / 课程编辑 / 课程表', () => {
  const slot: TimeSlot = {
    id: 'slot-1',
    name: '第 1 节',
    start: '08:00',
    end: '08:45'
  }
  const course: Course = {
    id: 'course-1',
    name: '数学',
    teacher: '李老师',
    room: '301',
    color: '#4F8EF7',
    note: '',
    autoExpandWhiteboard: false
  }

  function setupSchedule(): { store: FakeStore; ctrl: InstanceType<typeof AppController> } {
    const { store, ctrl } = setup()
    store.schedule = { semesterStart: null, timeSlots: [slot], courses: [course], lessons: [] }
    return { store, ctrl }
  }

  it('在课程表的格子里选择课程，修改课程定义后安排同步更新', () => {
    const { store, ctrl } = setupSchedule()
    const entry = ctrl.saveScheduleEntry({
      weekday: 1,
      slotId: slot.id,
      courseId: course.id
    })
    expect(entry).toMatchObject({
      name: '数学',
      start: '08:00',
      end: '08:45',
      slotId: slot.id,
      courseId: course.id
    })
    ctrl.saveCourse({ ...course, name: '高等数学', color: '#000000' })
    expect(store.schedule.lessons[0]).toMatchObject({ name: '高等数学', color: '#000000' })
  })

  it('节次时间重叠会被拒绝', () => {
    const { ctrl } = setupSchedule()
    expect(() =>
      ctrl.saveTimeSlot({
        name: '第 2 节',
        start: '08:30',
        end: '09:15'
      })
    ).toThrow(/时间冲突/)
  })

  it('正在被课程表使用的节次和课程不能删除', () => {
    const { ctrl } = setupSchedule()
    ctrl.saveScheduleEntry({ weekday: 2, slotId: slot.id, courseId: course.id })
    expect(() => ctrl.deleteTimeSlot(slot.id)).toThrow(/课程表/)
    expect(() => ctrl.deleteCourse(course.id)).toThrow(/课程表/)
  })

  it('自动展示作业白板：同一节课只触发一次', () => {
    const { store, ctrl } = setupSchedule()
    store.schedule.courses = [{ ...course, autoExpandWhiteboard: true }]
    store.schedule.lessons = [
      lesson(1, '08:00', '08:45', '数学', {
        courseId: course.id,
        slotId: slot.id
      })
    ]
    const widget = fakeWidget()
    const whiteboard = fakeWhiteboard()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ctrl.widget = widget as any
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ctrl.whiteboard = whiteboard as any
    const now = new Date(2026, 10, 23, 8, 30)
    expect(ctrl.checkHomeworkAutoShow(now)).toEqual({ opened: true, closed: false })
    expect(whiteboard.open).toHaveBeenCalledTimes(1)
    expect(whiteboard.open).toHaveBeenCalledWith(course.id, true, widget.barBounds)
    expect(ctrl.checkHomeworkAutoShow(now)).toEqual({ opened: false, closed: false })
    expect(whiteboard.open).toHaveBeenCalledTimes(1)
  })

  it('未勾选自动展开、也不是自习课时不会自动展示', () => {
    const { store, ctrl } = setupSchedule()
    store.schedule.lessons = [
      lesson(1, '08:00', '08:45', '数学', {
        courseId: course.id,
        slotId: slot.id
      })
    ]
    const widget = fakeWidget()
    const whiteboard = fakeWhiteboard()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ctrl.widget = widget as any
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ctrl.whiteboard = whiteboard as any
    expect(ctrl.checkHomeworkAutoShow(new Date(2026, 10, 23, 8, 30))).toEqual({
      opened: false,
      closed: false
    })
    expect(whiteboard.open).not.toHaveBeenCalled()
  })

  it('自习课即使没有勾选也会自动展示', () => {
    const { store, ctrl } = setupSchedule()
    const eveningSlot: TimeSlot = { id: 'slot-2', name: '晚自习', start: '19:00', end: '20:00' }
    store.schedule.timeSlots = [slot, eveningSlot]
    store.schedule.lessons = [
      lesson(1, '19:00', '20:00', '数学', {
        courseId: course.id,
        slotId: eveningSlot.id
      })
    ]
    const widget = fakeWidget()
    const whiteboard = fakeWhiteboard()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ctrl.widget = widget as any
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ctrl.whiteboard = whiteboard as any
    expect(ctrl.checkHomeworkAutoShow(new Date(2026, 10, 23, 19, 10))).toEqual({
      opened: true,
      closed: false
    })
    expect(whiteboard.open).toHaveBeenCalledWith(course.id, true, widget.barBounds)
  })

  it('挂件被隐藏时不会自动展示', () => {
    const { store, ctrl } = setupSchedule()
    store.schedule.courses = [{ ...course, autoExpandWhiteboard: true }]
    store.schedule.lessons = [
      lesson(1, '08:00', '08:45', '数学', {
        courseId: course.id,
        slotId: slot.id
      })
    ]
    const widget = fakeWidget()
    const whiteboard = fakeWhiteboard()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ctrl.widget = widget as any
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ctrl.whiteboard = whiteboard as any
    widget.isVisible = false
    expect(ctrl.checkHomeworkAutoShow(new Date(2026, 10, 23, 8, 30))).toEqual({
      opened: false,
      closed: false
    })
    expect(whiteboard.open).not.toHaveBeenCalled()

    // 挂件重新显示后，仍在进行的这节课会正常自动展示
    widget.isVisible = true
    expect(ctrl.checkHomeworkAutoShow(new Date(2026, 10, 23, 8, 40))).toEqual({
      opened: true,
      closed: false
    })
  })

  it('用户手动打开的白板不会被自动收起', () => {
    const { store, ctrl } = setupSchedule()
    store.schedule.lessons = [
      lesson(1, '08:00', '08:45', '数学', {
        courseId: course.id,
        slotId: slot.id
      })
    ]
    const widget = fakeWidget()
    const whiteboard = fakeWhiteboard()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ctrl.widget = widget as any
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ctrl.whiteboard = whiteboard as any
    ctrl.openHomeworkDrawer(course.id)
    expect(whiteboard.state.open).toBe(true)
    expect(whiteboard.state.auto).toBe(false)
    expect(ctrl.checkHomeworkAutoShow(new Date(2026, 10, 23, 8, 40))).toEqual({
      opened: false,
      closed: false
    })
    expect(ctrl.checkHomeworkAutoShow(new Date(2026, 10, 23, 9, 30))).toEqual({
      opened: false,
      closed: false
    })
    expect(whiteboard.close).not.toHaveBeenCalled()
  })

  it('自动展示的白板会在该节课结束后收起', () => {
    const { store, ctrl } = setupSchedule()
    store.schedule.courses = [{ ...course, autoExpandWhiteboard: true }]
    store.schedule.lessons = [
      lesson(1, '08:00', '08:45', '数学', {
        courseId: course.id,
        slotId: slot.id
      })
    ]
    const widget = fakeWidget()
    const whiteboard = fakeWhiteboard()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ctrl.widget = widget as any
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ctrl.whiteboard = whiteboard as any
    expect(ctrl.checkHomeworkAutoShow(new Date(2026, 10, 23, 8, 30)).opened).toBe(true)
    expect(ctrl.checkHomeworkAutoShow(new Date(2026, 10, 23, 9, 30))).toEqual({
      opened: false,
      closed: true
    })
    expect(whiteboard.close).toHaveBeenCalledTimes(1)
  })

  it('隐藏挂件会同时收起右半屏白板', () => {
    const { ctrl } = setupSchedule()
    const worker = fakeWidget()
    const whiteboard = fakeWhiteboard()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ctrl.widget = worker as any
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ctrl.whiteboard = whiteboard as any
    whiteboard.state = { open: true, courseId: 'c-math', auto: false }
    ctrl.hideWidget()
    expect(whiteboard.close).toHaveBeenCalledTimes(1)
    expect(worker.hide).toHaveBeenCalledTimes(1)
  })

  it('保存手写白板会更新修改时间，并保留 OCR 文字', () => {
    const { store, ctrl } = setupSchedule()
    const data = createEmptyWhiteboard()
    data.boards[0].strokes.push({
      color: '#111111',
      width: 4,
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.2, y: 0.3 }
      ]
    })
    data.boards[0].ocrText = '数学作业 第 3 页'
    const saved = ctrl.saveWhiteboard(data)
    expect(saved.updatedAt).toBeTruthy()
    expect(saved.boards[0].strokes).toHaveLength(1)
    expect(saved.boards[0].ocrText).toBe('数学作业 第 3 页')
    expect(store.whiteboard).toEqual(saved)
  })
})
