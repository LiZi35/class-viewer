/**
 * 挂件组件集成测试：真实的 Pinia store + 组件渲染，仅模拟 preload 暴露的 window.api 与系统时间。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { ElectronApi } from '@shared/ipc'
import type { AppState, Course, HomeworkDrawerState, Lesson } from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { createEmptyWhiteboard } from '@shared/whiteboard'
import { connectAppState } from '@renderer/stores/sync'
import WidgetView from '@renderer/views/WidgetView.vue'
import { lesson } from './helpers'

const LESSONS: Lesson[] = [
  lesson(1, '08:00', '08:45', '数学', { teacher: '李老师', room: '301' }),
  lesson(1, '08:55', '09:40', '英语', { teacher: '陈老师', room: '302' }),
  lesson(3, '10:00', '10:45', '语文')
]

const CLOSED_DRAWER: HomeworkDrawerState = {
  open: false,
  courseId: null,
  auto: false,
  placement: 'down'
}

function makeState(lessons: Lesson[]): AppState {
  return {
    schedule: { semesterStart: '2026-09-01', timeSlots: [], courses: [], lessons },
    settings: { ...DEFAULT_SETTINGS },
    whiteboard: createEmptyWhiteboard(),
    runtime: {
      platform: 'linux',
      autoLaunch: { supported: false, reason: null },
      tray: { available: true },
      windowPositioning: { supported: true, reason: null },
      shortcuts: [],
      dataPath: '/tmp/x.json',
      version: '1.0.0',
      ocr: {
        supported: false,
        languages: [],
        reason: '测试环境不支持系统 OCR',
        handwriting: { supported: false, languages: [], reason: '测试环境不支持手写识别' }
      }
    }
  }
}

let emitState: (s: AppState) => void = () => {}
let emitDrawer: (s: HomeworkDrawerState) => void = () => {}
const mounted: Array<ReturnType<typeof mount>> = []

function installApi(state: AppState): ElectronApi {
  const api = {
    getState: vi.fn(async () => ({ ok: true as const, data: state })),
    onStateChanged: vi.fn((cb: (s: AppState) => void) => {
      emitState = cb
      return () => {}
    }),
    onSystemResumed: vi.fn(() => () => {}),
    onManagerNavigate: vi.fn(() => () => {}),
    openManager: vi.fn(async () => ({ ok: true as const, data: undefined })),
    hideWidget: vi.fn(async () => ({ ok: true as const, data: undefined })),
    getHomeworkDrawerState: vi.fn(async () => ({ ok: true as const, data: CLOSED_DRAWER })),
    onHomeworkDrawerChanged: vi.fn((cb: (s: HomeworkDrawerState) => void) => {
      emitDrawer = cb
      return () => {}
    }),
    toggleHomeworkDrawer: vi.fn(async () => ({ ok: true as const, data: undefined })),
    closeHomeworkDrawer: vi.fn(async () => ({ ok: true as const, data: undefined })),
    openHomeworkDrawer: vi.fn(async () => ({ ok: true as const, data: undefined })),
    ocrRecognizeImage: vi.fn(async () => ({
      ok: true as const,
      data: { text: '', engine: 'system' as const, method: 'image' as const, language: null }
    })),
    ocrRecognizeBoard: vi.fn(async () => ({
      ok: true as const,
      data: { text: '', engine: 'system' as const, method: 'handwriting' as const, language: null }
    })),
    ocrRecognizeFile: vi.fn(async () => ({ ok: true as const, data: { canceled: true as const } })),
    ocrRecognizeClipboard: vi.fn(async () => ({
      ok: true as const,
      data: { text: '', engine: 'system' as const, method: 'image' as const, language: null }
    })),
    refreshOcr: vi.fn(async () => ({
      ok: true as const,
      data: {
        supported: false,
        languages: [],
        reason: null,
        handwriting: { supported: false, languages: [], reason: null }
      }
    })),
    copyText: vi.fn(async () => ({ ok: true as const, data: undefined }))
  } as unknown as ElectronApi
  window.api = api
  return api
}

/** 时钟是引用计数的单例：卸载之前的挂件，确保新挂件重新读取（模拟的）系统时间 */
async function mountAt(iso: string, lessons = LESSONS): Promise<ReturnType<typeof mount>> {
  mounted.splice(0).forEach((w) => w.unmount())
  setActivePinia(createPinia())
  vi.setSystemTime(new Date(iso))
  installApi(makeState(lessons))
  await connectAppState()
  const wrapper = mount(WidgetView)
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

describe('WidgetView', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    mounted.splice(0).forEach((w) => w.unmount())
    vi.useRealTimers()
  })

  it('正在上课：一栏显示当天全部课程，当前课反白并显示时间与教师，不显示教室', async () => {
    const w = await mountAt('2026-11-23T08:30:00') // 周一
    const cells = w.findAll('.cell')
    expect(cells.map((c) => c.find('.cell-name').text())).toEqual(['数学', '英语'])
    const current = w.find('.cell.is-current')
    expect(current.text()).toContain('数学')
    expect(current.text()).toContain('08:00–08:45')
    expect(current.text()).toContain('李老师')
    expect(w.find('.cell.is-next').text()).toContain('英语')
    expect(w.find('.cell-progress').exists()).toBe(true)

    const text = w.text()
    expect(text).toContain('本节剩余')
    expect(text).toContain('15:00')
    expect(text).toContain('下一节 英语 25:00 后')
    expect(text).toContain('第13周')
    // 主界面不显示教室
    expect(text).not.toContain('301')
    expect(text).not.toContain('302')
  })

  it('倒计时随真实时间推进，下课时刻自动切换为课间', async () => {
    const w = await mountAt('2026-11-23T08:44:58')
    expect(w.text()).toContain('00:02')
    await vi.advanceTimersByTimeAsync(2100)
    const text = w.text()
    expect(text).toContain('课间休息，距上课')
    expect(text).toContain('10:00')
    expect(text).toContain('下一节 英语 陈老师')
    expect(w.find('.cell.is-past').text()).toContain('数学')
    expect(w.find('.cell.is-next').text()).toContain('英语')
    expect(w.find('.cell.is-current').exists()).toBe(false)
  })

  it('尚未上课 / 今日结束 / 今日无课 / 课表为空', async () => {
    const before = await mountAt('2026-11-23T07:00:00')
    expect(before.text()).toContain('距第一节上课')
    expect(before.text()).toContain('1 小时 00 分')
    expect(before.text()).toContain('数学 李老师')

    const finished = await mountAt('2026-11-23T12:00:00')
    expect(finished.text()).toContain('今日课程已结束')
    expect(finished.text()).toContain('后天 10:00')
    expect(finished.text()).toContain('第一节 语文')
    expect(finished.findAll('.cell.is-past')).toHaveLength(2)

    const free = await mountAt('2026-11-24T12:00:00')
    expect(free.text()).toContain('今日无课程安排')
    expect(free.text()).toContain('明天 10:00')
    expect(free.find('.cell').exists()).toBe(false)

    const empty = await mountAt('2026-11-24T12:00:00', [])
    expect(empty.text()).toContain('还没有课程')
    expect(empty.find('button.strip-link').exists()).toBe(true)
  })

  it('跨越零点后自动切换到新一天的课程', async () => {
    const w = await mountAt('2026-11-22T23:59:59') // 周日
    expect(w.text()).toContain('今日无课程安排')
    await vi.advanceTimersByTimeAsync(1100)
    expect(w.text()).toContain('距第一节上课')
    expect(w.findAll('.cell')).toHaveLength(2)
  })

  it('最后一节课进行中时，下一节显示日期而不是长倒计时', async () => {
    const w = await mountAt('2026-11-23T09:00:00')
    expect(w.text()).toContain('下一节 后天 10:00 语文')
  })

  it('主进程广播新课表后立即更新', async () => {
    const w = await mountAt('2026-11-23T08:30:00')
    expect(w.text()).toContain('数学')
    emitState(makeState([lesson(1, '08:10', '09:00', '物理')]))
    await flushPromises()
    expect(w.text()).toContain('物理')
    expect(w.text()).not.toContain('数学')
  })

  it('根据设置隐藏教师、下一节与倒计时', async () => {
    const w = await mountAt('2026-11-23T08:30:00')
    emitState({
      ...makeState(LESSONS),
      settings: {
        ...DEFAULT_SETTINGS,
        showTeacher: false,
        showNextLesson: false,
        showCountdown: false
      }
    })
    await flushPromises()
    const text = w.text()
    expect(text).not.toContain('李老师')
    expect(text).not.toContain('下一节')
    expect(text).not.toContain('15:00')
  })

  it('存在冲突时显示警告按钮', async () => {
    const w = await mountAt('2026-11-23T08:30:00', [
      ...LESSONS,
      lesson(1, '08:30', '09:00', '冲突课')
    ])
    expect(w.find('.widget-btn.is-warning').exists()).toBe(true)
  })

  it('点击作业白板按钮请求切换抽屉；主进程广播后抽屉展开并显示科目页', async () => {
    const w = await mountAt('2026-11-23T08:30:00')
    const button = w
      .findAll('.widget-btn')
      .find((item) => item.attributes('title')?.includes('作业白板'))
    expect(button).toBeTruthy()
    await button!.trigger('click')
    expect(window.api.toggleHomeworkDrawer).toHaveBeenCalled()

    expect(w.find('.homework-drawer').exists()).toBe(false)
    emitDrawer({ open: true, courseId: null, auto: true, placement: 'down' })
    await flushPromises()

    const drawer = w.find('.homework-drawer')
    expect(drawer.exists()).toBe(true)
    expect(drawer.text()).toContain('作业白板')
    expect(drawer.text()).toContain('课程自动展示')
    // 课程表为空时只有通用白板一页
    expect(drawer.findAll('.page-item')).toHaveLength(1)
    expect(drawer.find('.page-item').text()).toContain('通用白板')
  })

  it('抽屉为每个科目显示独立一页，可切换科目', async () => {
    const w = await mountAt('2026-11-23T08:30:00')
    const math: Course = {
      id: 'c-math',
      name: '数学',
      teacher: '李老师',
      room: '301',
      color: '#4F8EF7',
      note: '',
      autoExpandWhiteboard: false
    }
    const english: Course = {
      id: 'c-en',
      name: '英语',
      teacher: '陈老师',
      room: '302',
      color: '#2BB673',
      note: '',
      autoExpandWhiteboard: false
    }
    emitState({
      ...makeState(LESSONS),
      schedule: {
        semesterStart: '2026-09-01',
        timeSlots: [],
        courses: [math, english],
        lessons: LESSONS
      }
    })
    await flushPromises()

    // 自动展示时主进程指定“英语”，抽屉直接打开该科目页
    emitDrawer({ open: true, courseId: english.id, auto: true, placement: 'down' })
    await flushPromises()
    const items = w.findAll('.page-item')
    expect(items).toHaveLength(3) // 通用白板 + 数学 + 英语
    expect(w.find('.board-page').text()).toBe('英语')

    const mathPage = items.find((item) => item.text().includes('数学'))
    expect(mathPage).toBeTruthy()
    await mathPage!.trigger('click')
    expect(w.find('.board-page').text()).toBe('数学')
  })

  it('抽屉的关闭按钮与 Esc 都会请求主进程收起', async () => {
    const w = await mountAt('2026-11-23T08:30:00')
    emitDrawer({ open: true, courseId: null, auto: false, placement: 'down' })
    await flushPromises()

    await w.find('.drawer-btn.is-close').trigger('click')
    expect(window.api.closeHomeworkDrawer).toHaveBeenCalledTimes(1)

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(window.api.closeHomeworkDrawer).toHaveBeenCalledTimes(2)
  })
})
