/**
 * 右半屏桌面白板渲染测试：真实 Pinia store + 独立白板视图，模拟 preload API。
 * 覆盖按科目页切换、自动展示标记、翻页/收起快捷键、页栏折叠与 OCR 面板开关。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import type { ElectronApi } from '@shared/ipc'
import type { AppState, Course, HomeworkDrawerState, Lesson, RuntimeInfo } from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { createEmptyWhiteboard, ensureBoard } from '@shared/whiteboard'
import { connectAppState } from '@renderer/stores/sync'
import { useWhiteboardStore } from '@renderer/stores/whiteboard'
import HomeworkWhiteboardView from '@renderer/views/HomeworkWhiteboardView.vue'
import { lesson } from './helpers'

const RUNTIME: RuntimeInfo = {
  platform: 'win32',
  autoLaunch: { supported: false, reason: null },
  tray: { available: true },
  windowPositioning: { supported: true, reason: null },
  shortcuts: [],
  dataPath: 'F:/tmp/class-viewer.json',
  version: '1.0.0',
  ocr: {
    supported: false,
    languages: [],
    reason: '测试环境不启用系统 OCR',
    handwriting: { supported: false, languages: [], reason: '测试环境不启用系统 OCR' }
  }
}

const MATH: Course = {
  id: 'c-math',
  name: '数学',
  teacher: '李老师',
  room: '301',
  color: '#4F8EF7',
  note: '',
  autoExpandWhiteboard: false
}
const ENGLISH: Course = {
  id: 'c-en',
  name: '英语',
  teacher: '陈老师',
  room: '302',
  color: '#2BB673',
  note: '',
  autoExpandWhiteboard: false
}
const LESSONS: Lesson[] = [
  lesson(1, '08:00', '08:45', '数学', { courseId: MATH.id }),
  lesson(1, '09:00', '09:45', '英语', { courseId: ENGLISH.id })
]

function makeState(): AppState {
  return {
    schedule: {
      semesterStart: '2026-09-01',
      timeSlots: [],
      courses: [MATH, ENGLISH],
      lessons: LESSONS
    },
    settings: { ...DEFAULT_SETTINGS },
    whiteboard: createEmptyWhiteboard(),
    runtime: RUNTIME
  }
}

let emitDrawer: (state: HomeworkDrawerState) => void = () => {}
let closeDrawer: ReturnType<typeof vi.fn>
let openManager: ReturnType<typeof vi.fn>
const mounted: Array<ReturnType<typeof mount>> = []

function installApi(initial: HomeworkDrawerState): void {
  closeDrawer = vi.fn(async () => ({ ok: true as const, data: undefined }))
  openManager = vi.fn(async () => ({ ok: true as const, data: undefined }))
  const state = makeState()
  window.api = {
    getState: vi.fn(async () => ({ ok: true as const, data: state })),
    onStateChanged: vi.fn(() => () => {}),
    onSystemResumed: vi.fn(() => () => {}),
    getHomeworkDrawerState: vi.fn(async () => ({ ok: true as const, data: initial })),
    onHomeworkDrawerChanged: vi.fn((listener: (next: HomeworkDrawerState) => void) => {
      emitDrawer = listener
      return () => {}
    }),
    closeHomeworkDrawer: closeDrawer,
    openManager
  } as unknown as ElectronApi
}

async function mountBoard(initial: HomeworkDrawerState): Promise<ReturnType<typeof mount>> {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount())
  setActivePinia(createPinia())
  vi.setSystemTime(new Date('2026-11-23T08:30:00'))
  installApi(initial)
  await connectAppState()
  const wrapper = mount(HomeworkWhiteboardView, { attachTo: document.body })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

describe('HomeworkWhiteboardView（右半屏白板）', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount())
    vi.useRealTimers()
  })

  it('按指定科目打开独立白板窗口，科目列表默认收起并可按需切换', async () => {
    const w = await mountBoard({ open: true, courseId: ENGLISH.id, auto: true })
    expect(w.find('.homework-whiteboard').exists()).toBe(true)
    expect(w.find('.homework-board').exists()).toBe(true)
    expect(w.find('.wb-auto').text()).toBe('自动展示')
    expect(w.find('.board-page').text()).toBe('英语')
    expect(w.find('.wb-topline').text()).toContain('作业白板')
    expect(w.find('.wb-clock').text()).toMatch(/^\d{2}:\d{2}$/)
    expect(w.find('.wb-menu-pop').exists()).toBe(false)
    expect(w.find('.wb-pages-pop').exists()).toBe(false)
    expect(w.find('.ocr-sheet').exists()).toBe(false)
    expect(w.find('.canvas-tool[data-tool="select"]').exists()).toBe(false)

    await w.find('.wb-dock-add').trigger('click')
    const items = w.findAll('.page-item')
    expect(items).toHaveLength(3) // 通用白板 + 数学 + 英语
    expect(w.find('.wb-pages-pop').exists()).toBe(true)
    expect(items.map((item) => item.find('.page-name').text())).toEqual([
      '通用白板',
      '数学',
      '英语'
    ])
    expect(w.find('.wb-page-indicator').text().replace(/\s+/g, '')).toBe('3/3')

    await items.find((item) => item.text().includes('数学'))!.trigger('click')
    expect(w.find('.board-page').text()).toBe('数学')
    expect(w.find('.wb-page-indicator').text().replace(/\s+/g, '')).toBe('2/3')
    expect(w.find('.wb-pages-pop').exists()).toBe(false)

    emitDrawer({ open: true, courseId: ENGLISH.id, auto: false })
    await flushPromises()
    expect(w.find('.board-page').text()).toBe('英语')
    expect(w.find('.wb-auto').exists()).toBe(false)
  })

  it('PageUp / PageDown 翻页，科目列表可从底部按钮展开再收起', async () => {
    const w = await mountBoard({ open: true, courseId: null, auto: false })
    expect(w.find('.board-page').text()).toBe('数学')
    expect(w.find('.wb-pages-pop').exists()).toBe(false)

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown' }))
    await flushPromises()
    expect(w.find('.board-page').text()).toBe('英语')

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageUp' }))
    await flushPromises()
    expect(w.find('.board-page').text()).toBe('数学')

    const toggle = w.find('.wb-dock-add')
    await toggle.trigger('click')
    expect(w.find('.wb-pages-pop').exists()).toBe(true)
    await w.find('.wb-page-count').trigger('click')
    expect(w.find('.wb-pages-pop').exists()).toBe(false)
  })

  it('菜单里的收起白板与 Esc 都会请求收起白板；Esc 先关闭弹出层', async () => {
    const w = await mountBoard({ open: true, courseId: null, auto: false })
    await w.find('.wb-menu-dock').trigger('click')
    expect(w.find('.wb-menu-pop').exists()).toBe(true)

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(closeDrawer).not.toHaveBeenCalled()
    expect(w.find('.wb-menu-pop').exists()).toBe(false)

    await w.find('.wb-menu-dock').trigger('click')
    await w.find('.wb-menu-item.is-close').trigger('click')
    await flushPromises()
    expect(closeDrawer).toHaveBeenCalledTimes(1)

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(closeDrawer).toHaveBeenCalledTimes(2)
  })

  it('文字识别默认收起，点击底部“识别”按钮后才滑出面板', async () => {
    const w = await mountBoard({ open: true, courseId: MATH.id, auto: false })
    expect(w.find('.ocr-sheet').exists()).toBe(false)
    const toggle = w.find('.ocr-toggle')
    expect(toggle.attributes('aria-pressed')).toBe('false')
    expect(toggle.text()).toContain('识别')

    await toggle.trigger('click')
    await flushPromises()
    expect(w.find('.ocr-sheet').exists()).toBe(true)
    expect(toggle.attributes('aria-pressed')).toBe('true')
    expect(w.find('.ocr-sheet .ocr-panel').exists()).toBe(true)
  })

  it('科目列表和菜单里的“管理科目”都能打开课程编辑页', async () => {
    const w = await mountBoard({ open: true, courseId: null, auto: false })
    await w.find('.wb-dock-add').trigger('click')
    await w.find('.page-add').trigger('click')
    expect(openManager).toHaveBeenCalledWith('courses')

    await w.find('.wb-menu-dock').trigger('click')
    await w.find('.wb-menu-item').trigger('click')
    expect(openManager).toHaveBeenCalledTimes(2)
  })

  it('启用 OCR 覆盖后文字显示在画布上；取消覆盖后恢复空白提示', async () => {
    const w = await mountBoard({ open: true, courseId: null, auto: false })
    // 08:30 正在上数学课，先切到始终存在的通用白板页
    await w.find('.wb-dock-add').trigger('click')
    const general = w.findAll('.page-item').find((item) => item.text().includes('通用白板'))!
    await general.trigger('click')
    await flushPromises()

    const store = useWhiteboardStore()
    const board = store.data.boards.find((item) => item.courseId === null)!
    expect(w.find('.ocr-overlay').exists()).toBe(false)
    expect(w.find('.canvas-empty').exists()).toBe(true)

    board.ocrText = '第一行作业\n第二行作业'
    await nextTick()
    expect(w.find('.ocr-overlay').exists()).toBe(false)

    board.ocrOverlay = true
    await nextTick()
    expect(w.find('.ocr-overlay').exists()).toBe(true)
    expect(w.find('.ocr-overlay-text').text()).toContain('第一行作业')
    expect(w.find('.ocr-overlay-text').text()).toContain('第二行作业')
    expect(w.find('.wb-ocr-tag').text()).toContain('覆盖中')
    expect(w.find('.canvas-empty').exists()).toBe(false)
    expect(w.find('.canvas').classes()).toContain('is-ocr-overlay')
    expect(w.find('.canvas-tool[data-tool="pen"]').attributes('disabled')).toBeDefined()
    expect(w.find('.canvas-tool[data-tool="eraser"]').attributes('disabled')).toBeDefined()
    expect(w.findAll('.ocr-overlay-title')).toHaveLength(0)

    board.ocrOverlay = false
    await nextTick()
    expect(w.find('.ocr-overlay').exists()).toBe(false)
    expect(w.find('.wb-ocr-tag').text()).toBe('已识别')
    expect(w.find('.canvas-empty').exists()).toBe(true)
    expect(w.find('.canvas').classes()).not.toContain('is-ocr-overlay')
    expect(w.find('.canvas-tool[data-tool="pen"]').attributes('disabled')).toBeUndefined()
  })

  it('OCR 覆盖会汇总所有科目的作业文字并显示在同一个白板上', async () => {
    const w = await mountBoard({ open: true, courseId: null, auto: false })
    await w.find('.wb-dock-add').trigger('click')
    await w
      .findAll('.page-item')
      .find((item) => item.text().includes('通用白板'))!
      .trigger('click')
    await flushPromises()

    const store = useWhiteboardStore()
    const general = store.data.boards.find((item) => item.courseId === null)!
    const math = ensureBoard(store.data, MATH.id, MATH.name)
    const english = ensureBoard(store.data, ENGLISH.id, ENGLISH.name)
    general.ocrText = '通用练习'
    math.ocrText = '数学作业 1'
    english.ocrText = '英语作业 2'
    for (const board of [general, math, english]) board.ocrOverlay = true
    await nextTick()

    expect(w.findAll('.ocr-overlay-section')).toHaveLength(3)
    expect(w.findAll('.ocr-overlay-title').map((item) => item.text())).toEqual([
      '通用白板',
      '数学',
      '英语'
    ])
    const text = w.find('.ocr-overlay-text').text()
    expect(text).toContain('通用练习')
    expect(text).toContain('数学作业 1')
    expect(text).toContain('英语作业 2')
    expect(w.find('.wb-ocr-tag').text()).toContain('全部科目')
  })
})
