/**
 * 课程数据 JSON 导入导出。文件对话框与文件读写只在主进程完成，渲染进程不接触文件系统。
 */
import { randomUUID } from 'node:crypto'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, dialog, type BrowserWindow } from 'electron'
import type { ScheduleData } from '../../shared/types'
import type { FileActionResult } from '../../shared/ipc'
import { LIMITS, buildExportFile, parseScheduleImport } from '../../shared/validation'

const JSON_FILTERS = [{ name: '课程表 JSON', extensions: ['json'] }]

function dateStamp(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
}

export async function exportScheduleToFile(
  parent: BrowserWindow | null,
  schedule: ScheduleData
): Promise<FileActionResult> {
  const now = new Date()
  const options = {
    title: '导出课程数据',
    defaultPath: join(app.getPath('documents'), `课程表-${dateStamp(now)}.json`),
    filters: JSON_FILTERS
  }
  const result = parent
    ? await dialog.showSaveDialog(parent, options)
    : await dialog.showSaveDialog(options)
  if (result.canceled || !result.filePath) return { canceled: true }

  const content = JSON.stringify(buildExportFile(schedule, now), null, 2)
  await writeFile(result.filePath, content, 'utf8')
  return { canceled: false, count: schedule.lessons.length, filePath: result.filePath }
}

/**
 * 选择并解析导入文件。只返回解析结果，由调用方决定是否写入，
 * 任何一步失败都会抛出带中文说明的错误，原有数据保持不变。
 */
export async function pickScheduleImport(
  parent: BrowserWindow | null
): Promise<{ canceled: true } | { canceled: false; filePath: string; schedule: ScheduleData }> {
  const options = {
    title: '导入课程数据',
    properties: ['openFile' as const],
    filters: JSON_FILTERS
  }
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options)
  const filePath = result.filePaths[0]
  if (result.canceled || !filePath) return { canceled: true }

  const info = await stat(filePath)
  if (info.size > LIMITS.importFileBytes)
    throw new Error('文件过大（超过 2 MB），请确认选择了正确的课程表文件')

  // 去掉 Windows 记事本可能写入的 BOM
  const text = (await readFile(filePath, 'utf8')).replace(/^\uFEFF/, '')
  const parsed = parseScheduleImport(text, randomUUID)
  if (!parsed.ok) throw new Error(`导入失败：${parsed.error}`)
  return { canceled: false, filePath, schedule: parsed.data }
}
