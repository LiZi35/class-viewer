/**
 * OCR 面板测试：重点是送往主进程的笔画必须是普通对象。
 * Pinia 里的白板是响应式 Proxy，直接通过 IPC 结构化克隆会抛
 * “An object could not be cloned.”，这里用 structuredClone 复现同样的约束。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { isReactive, reactive } from 'vue'
import type { ElectronApi } from '@shared/ipc'
import type { RuntimeInfo, WhiteboardBoard } from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { useSettingsStore } from '@renderer/stores/settings'
import OcrPanel from '@renderer/components/whiteboard/OcrPanel.vue'

const RUNTIME: RuntimeInfo = {
  platform: 'win32',
  autoLaunch: { supported: false, reason: null },
  tray: { available: true },
  windowPositioning: { supported: true, reason: null },
  shortcuts: [],
  dataPath: '/tmp/x.json',
  version: '1.0.0',
  ocr: {
    supported: true,
    languages: ['zh-Hans-CN'],
    reason: null,
    handwriting: { supported: true, languages: [2052], reason: null }
  }
}

function makeBoard(): WhiteboardBoard {
  return reactive<WhiteboardBoard>({
    courseId: null,
    courseName: '通用白板',
    strokes: [
      {
        color: '#111111',
        width: 4,
        points: [
          { x: 0.1, y: 0.2 },
          { x: 0.3, y: 0.4 }
        ]
      }
    ],
    ocrText: '',
    ocrUpdatedAt: null,
    ocrOverlay: false,
    updatedAt: '2026-12-11T14:24:32.000Z'
  })
}

describe('OcrPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useSettingsStore().hydrate({ ...DEFAULT_SETTINGS }, RUNTIME)
  })

  it('识别本页：笔画转成普通对象后再发 IPC，识别结果写回当前页', async () => {
    const board = makeBoard()
    let received: {
      image: string
      strokes: Array<{ points: Array<{ x: number; y: number }> }>
    } | null = null
    const ocrRecognizeBoard = vi.fn(async (request: unknown) => {
      // 与 Electron IPC 一样做结构化克隆：Vue Proxy 会抛 DataCloneError
      structuredClone(request)
      received = request as typeof received
      return {
        ok: true as const,
        data: {
          text: '我',
          engine: 'system' as const,
          method: 'handwriting' as const,
          language: 'zh-Hans-CN'
        }
      }
    })
    window.api = { ocrRecognizeBoard } as unknown as ElectronApi

    const wrapper = mount(OcrPanel, {
      props: {
        board,
        snapshot: () => 'data:image/png;base64,iVBORw0KGgo=',
        ensureBoard: () => board
      }
    })
    await wrapper.find('.ocr-btn.is-primary').trigger('click')
    await flushPromises()

    expect(ocrRecognizeBoard).toHaveBeenCalledTimes(1)
    expect(received).not.toBeNull()
    expect(received!.strokes).toHaveLength(1)
    expect(received!.strokes[0].points[0]).toEqual({ x: 0.1, y: 0.2 })
    expect(isReactive(received!.strokes)).toBe(false)
    expect(isReactive(received!.strokes[0])).toBe(false)
    // 结果写回白板页，并提示使用的识别方式
    expect(board.ocrText).toBe('我')
    expect(board.ocrUpdatedAt).toBeTruthy()
    expect(wrapper.text()).toContain('手写识别')
    wrapper.unmount()
  })

  it('识别文字可覆盖到白板并随编辑同步；清空文字会自动取消覆盖', async () => {
    const board = makeBoard()
    board.ocrText = '数学作业'
    board.ocrUpdatedAt = '2026-12-11T14:24:32.000Z'
    const wrapper = mount(OcrPanel, {
      props: { board, snapshot: () => null, ensureBoard: () => board }
    })
    const overlayBtn = wrapper.find('.ocr-overlay-btn')
    expect(overlayBtn.exists()).toBe(true)
    expect(overlayBtn.text()).toContain('覆盖到白板')
    expect(overlayBtn.attributes('aria-pressed')).toBe('false')

    await overlayBtn.trigger('click')
    expect(board.ocrOverlay).toBe(true)
    expect(overlayBtn.text()).toContain('取消白板覆盖')
    expect(overlayBtn.attributes('aria-pressed')).toBe('true')
    expect(wrapper.text()).toContain('已覆盖到白板')
    expect(wrapper.text()).toContain('白板笔迹已自动隐藏')

    await wrapper.find('.ocr-text').setValue('数学作业 第 4 页')
    expect(board.ocrText).toBe('数学作业 第 4 页')
    expect(board.ocrOverlay).toBe(true)

    await overlayBtn.trigger('click')
    expect(board.ocrOverlay).toBe(false)
    expect(wrapper.text()).toContain('已取消白板覆盖')
    expect(wrapper.text()).toContain('已恢复手写笔迹')

    await overlayBtn.trigger('click')
    expect(board.ocrOverlay).toBe(true)
    const clear = wrapper.findAll('.ocr-link').find((item) => item.text().includes('清空文字'))!
    await clear.trigger('click')
    expect(board.ocrText).toBe('数学作业 第 4 页')
    await clear.trigger('click')
    expect(board.ocrText).toBe('')
    expect(board.ocrOverlay).toBe(false)
    expect(overlayBtn.attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('没有识别文字时“覆盖到白板”按钮不可用', () => {
    const board = makeBoard()
    const wrapper = mount(OcrPanel, {
      props: { board, snapshot: () => null, ensureBoard: () => board }
    })
    expect(wrapper.find('.ocr-overlay-btn').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('覆盖操作会同步所有科目页的覆盖状态', async () => {
    const math = makeBoard()
    math.ocrText = '数学作业'
    const english = reactive<WhiteboardBoard>({
      ...math,
      courseId: 'c-en',
      courseName: '英语',
      ocrText: '英语作业'
    })
    const wrapper = mount(OcrPanel, {
      props: {
        board: math,
        allBoards: [math, english],
        snapshot: () => null,
        ensureBoard: () => math
      }
    })
    const button = wrapper.find('.ocr-overlay-btn')
    await button.trigger('click')
    expect(math.ocrOverlay).toBe(true)
    expect(english.ocrOverlay).toBe(true)
    expect(wrapper.text()).toContain('全部科目')

    await button.trigger('click')
    expect(math.ocrOverlay).toBe(false)
    expect(english.ocrOverlay).toBe(false)
    wrapper.unmount()
  })

  it('系统手写识别与图片识别都不可用时显示原因和“重新检测”按钮', async () => {
    const store = useSettingsStore()
    store.hydrate(
      { ...DEFAULT_SETTINGS },
      {
        ...RUNTIME,
        ocr: {
          supported: false,
          languages: [],
          reason: '系统 OCR 初始化失败：测试',
          handwriting: { supported: false, languages: [], reason: '手写识别初始化失败：测试' }
        }
      }
    )
    const board = makeBoard()
    window.api = { refreshOcr: vi.fn() } as unknown as ElectronApi
    const wrapper = mount(OcrPanel, {
      props: { board, snapshot: () => null, ensureBoard: () => board }
    })
    expect(wrapper.text()).toContain('系统 OCR 初始化失败：测试')
    expect(wrapper.text()).toContain('手写识别初始化失败：测试')
    expect(wrapper.find('.ocr-btn.is-primary').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('重新检测')
    wrapper.unmount()
  })
})
