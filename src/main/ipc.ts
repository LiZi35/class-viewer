/**
 * IPC 处理函数注册。每个通道：校验调用来源 → 用 zod 校验参数 → 执行 → 包装为 IpcResult。
 */
import { BrowserWindow, clipboard, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { IPC, MANAGER_TABS, type IpcResult, type ManagerTab } from '../shared/ipc'
import {
  courseInputSchema,
  formatZodError,
  lessonInputSchema,
  ocrBoardRequestSchema,
  ocrImageDataUrlSchema,
  scheduleEntryInputSchema,
  semesterStartInputSchema,
  settingsPatchSchema,
  timeSlotInputSchema,
  whiteboardSchema
} from '../shared/validation'
import { OCR_TEXT_MAX } from '../shared/ocr'
import type { AppController } from './controller'
import type { OcrService } from './services/ocr'
import { exportScheduleToFile, pickScheduleImport } from './services/scheduleFiles'

const noArgs = z.tuple([])

function handle<A extends unknown[], R>(
  ctrl: AppController,
  channel: string,
  argsSchema: z.ZodType<A>,
  fn: (event: IpcMainInvokeEvent, ...args: A) => R | Promise<R>
): void {
  ipcMain.handle(channel, async (event, ...rawArgs: unknown[]): Promise<IpcResult<R>> => {
    if (!ctrl.isTrustedSender(event.sender)) {
      return { ok: false, error: '拒绝来自未知页面的请求' }
    }
    const parsed = argsSchema.safeParse(rawArgs)
    if (!parsed.success) return { ok: false, error: `参数错误：${formatZodError(parsed.error)}` }
    try {
      return { ok: true, data: await fn(event, ...parsed.data) }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error(`[ipc] ${channel} 失败:`, message)
      return { ok: false, error: message }
    }
  })
}

export function registerIpcHandlers(ctrl: AppController, ocr: OcrService): void {
  const parentOf = (e: IpcMainInvokeEvent): BrowserWindow | null =>
    BrowserWindow.fromWebContents(e.sender)

  handle(ctrl, IPC.getState, noArgs, () => ctrl.getState())

  handle(ctrl, IPC.saveLesson, z.tuple([lessonInputSchema]), (_e, input) => ctrl.saveLesson(input))
  handle(ctrl, IPC.deleteLesson, z.tuple([z.string().min(1).max(64)]), (_e, id) =>
    ctrl.deleteLesson(id)
  )
  handle(ctrl, IPC.saveTimeSlot, z.tuple([timeSlotInputSchema]), (_e, input) =>
    ctrl.saveTimeSlot(input)
  )
  handle(ctrl, IPC.deleteTimeSlot, z.tuple([z.string().min(1).max(64)]), (_e, id) =>
    ctrl.deleteTimeSlot(id)
  )
  handle(ctrl, IPC.saveCourse, z.tuple([courseInputSchema]), (_e, input) => ctrl.saveCourse(input))
  handle(ctrl, IPC.deleteCourse, z.tuple([z.string().min(1).max(64)]), (_e, id) =>
    ctrl.deleteCourse(id)
  )
  handle(ctrl, IPC.saveScheduleEntry, z.tuple([scheduleEntryInputSchema]), (_e, input) =>
    ctrl.saveScheduleEntry(input)
  )
  handle(ctrl, IPC.deleteScheduleEntry, z.tuple([z.string().min(1).max(64)]), (_e, id) =>
    ctrl.deleteScheduleEntry(id)
  )
  handle(ctrl, IPC.setSemesterStart, z.tuple([semesterStartInputSchema]), (_e, date) =>
    ctrl.setSemesterStart(date)
  )
  handle(ctrl, IPC.loadSampleSchedule, noArgs, () => ctrl.loadSampleSchedule())
  handle(ctrl, IPC.clearSchedule, noArgs, () => ctrl.clearSchedule())

  handle(ctrl, IPC.exportSchedule, noArgs, (e) =>
    exportScheduleToFile(parentOf(e), ctrl.store.getSchedule())
  )
  handle(ctrl, IPC.importSchedule, noArgs, async (e) => {
    const picked = await pickScheduleImport(parentOf(e))
    if (picked.canceled) return picked
    // 只有完整通过校验才替换数据，失败时原数据保持不变
    ctrl.replaceSchedule(picked.schedule)
    return {
      canceled: false as const,
      count: picked.schedule.lessons.length,
      filePath: picked.filePath
    }
  })

  handle(ctrl, IPC.saveWhiteboard, z.tuple([whiteboardSchema]), (_e, data) =>
    ctrl.saveWhiteboard(data)
  )

  // ---- 作业白板抽屉 ----
  // preload 总会传入参数（未指定科目时传 null），因此这里用非可选元组
  const courseIdArg = z.string().min(1).max(64).nullable()
  handle(ctrl, IPC.openHomeworkDrawer, z.tuple([courseIdArg]), (_e, courseId) =>
    ctrl.openHomeworkDrawer(courseId)
  )
  handle(ctrl, IPC.closeHomeworkDrawer, noArgs, () => ctrl.closeHomeworkDrawer())
  handle(ctrl, IPC.toggleHomeworkDrawer, z.tuple([courseIdArg]), (_e, courseId) =>
    ctrl.toggleHomeworkDrawer(courseId)
  )
  handle(
    ctrl,
    IPC.getHomeworkDrawerState,
    noArgs,
    () =>
      ctrl.homeworkDrawerState ?? {
        open: false,
        courseId: null,
        auto: false,
        placement: 'down'
      }
  )

  // ---- OCR ----
  handle(ctrl, IPC.ocrRecognizeImage, z.tuple([ocrImageDataUrlSchema]), (_e, dataUrl) =>
    ocr.recognizeDataUrl(dataUrl)
  )
  handle(ctrl, IPC.ocrRecognizeBoard, z.tuple([ocrBoardRequestSchema]), (_e, request) =>
    ocr.recognizeBoard(request)
  )
  handle(ctrl, IPC.ocrRecognizeFile, noArgs, (e) => ocr.recognizeFromFile(parentOf(e)))
  handle(ctrl, IPC.ocrRecognizeClipboard, noArgs, () => ocr.recognizeClipboard())
  handle(ctrl, IPC.ocrRefresh, noArgs, async () => {
    const info = await ocr.refresh()
    // 检测结果会随运行时信息广播给所有窗口
    ctrl.broadcast()
    return info
  })
  handle(ctrl, IPC.copyText, z.tuple([z.string().max(OCR_TEXT_MAX * 5)]), (_e, text) =>
    clipboard.writeText(text)
  )

  handle(ctrl, IPC.updateSettings, z.tuple([settingsPatchSchema]), (_e, patch) =>
    ctrl.updateSettings(patch)
  )
  handle(ctrl, IPC.resetSettings, noArgs, () => ctrl.resetSettings())

  handle(
    ctrl,
    IPC.openManager,
    z.tuple([z.enum(MANAGER_TABS).optional()]),
    (_e, tab?: ManagerTab) => ctrl.openManager(tab)
  )
  handle(ctrl, IPC.hideWidget, noArgs, () => ctrl.hideWidget())
}
