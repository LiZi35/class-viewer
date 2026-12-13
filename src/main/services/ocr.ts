/**
 * OCR 识别服务。
 *
 * 两条识别路径：
 * 1. 手写识别（默认，用于“识别本页”）：用 Windows 自带的手写识别器
 *    （Microsoft.Ink / Tablet PC 组件，系统自带中文手写识别器）逐行识别笔画。
 *    Windows.Media.Ocr 只擅长印刷体，对连笔手写经常返回空结果，因此白板页面优先走这里。
 * 2. 图片识别：Windows.Media.Ocr，用于印刷体截图 / 照片（选择图片、剪贴板），
 *    以及手写识别失败后的兜底。
 *
 * 也可以在设置中改用自定义 http(s) OCR 接口。
 * 所有系统能力都在后台异步检测，检测失败时可以重新检测，不会阻塞程序启动。
 */
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { app, clipboard, dialog, type BrowserWindow } from 'electron'
import type { AppSettings, OcrRuntimeInfo } from '../../shared/types'
import type { OcrBoardRequest, OcrFileResult, OcrResult } from '../../shared/ipc'
import {
  OCR_IMAGE_MAX_BYTES,
  buildHandwritingPayload,
  cleanInkText,
  cleanOcrText,
  ocrLanguageToLcid,
  parseOcrDetection
} from '../../shared/ocr'

const SYSTEM_OCR_TIMEOUT_MS = 25_000
const HANDWRITING_TIMEOUT_MS = 20_000
const DETECT_TIMEOUT_MS = 20_000
const CUSTOM_OCR_TIMEOUT_MS = 20_000

const CHECKING_RUNTIME: OcrRuntimeInfo = {
  supported: false,
  languages: [],
  reason: '正在检测系统 OCR…',
  handwriting: { supported: false, languages: [], reason: '正在检测手写识别…' }
}

function resolvePowerShell(): string {
  const root = process.env['SystemRoot'] ?? process.env['windir'] ?? 'C:\\Windows'
  const absolute = join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return existsSync(absolute) ? absolute : 'powershell.exe'
}

const POWERSHELL = resolvePowerShell()
const POWERSHELL_ARGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass']

/** 通过 -EncodedCommand 传入脚本，避免命令行引号与中文编码问题 */
function encodedCommand(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64')
}

function psQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function runPowerShell(
  script: string,
  timeoutMs: number
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      POWERSHELL,
      [...POWERSHELL_ARGS, '-EncodedCommand', encodedCommand(script)],
      { timeout: timeoutMs, windowsHide: true, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          const timedOut = error.killed || error.signal === 'SIGTERM'
          reject(
            new Error(
              timedOut
                ? `系统 OCR 执行超时（${Math.round(timeoutMs / 1000)} 秒）`
                : `${error.message}${stderr ? `：${String(stderr).trim()}` : ''}`
            )
          )
          return
        }
        resolve({ stdout: String(stdout), stderr: String(stderr) })
      }
    )
  })
}

async function readTextOrNull(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch {
    return null
  }
}

/**
 * 能力检测脚本：一次性返回图片 OCR 语言与手写识别器列表（UTF-8 JSON 文件），
 * 两项各自 try/catch，任何一项失败都不影响另一项。
 */
function buildDetectScript(outputPath: string): string {
  return `
$ErrorActionPreference = 'Stop'
$info = [ordered]@{
  ocrLanguages = @()
  ocrError = $null
  inkRecognizers = @()
  inkError = $null
}
try {
  [void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  $info.ocrLanguages = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag })
} catch {
  $info.ocrError = $_.Exception.Message
}
try {
  $inkRoot = Join-Path $env:WINDIR 'assembly\\GAC_MSIL\\Microsoft.Ink'
  $inkDll = Get-ChildItem -Path $inkRoot -Recurse -Filter 'Microsoft.Ink.dll' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($null -eq $inkDll) { throw 'Microsoft.Ink 组件不可用' }
  Add-Type -Path $inkDll.FullName
  $collection = New-Object Microsoft.Ink.Recognizers
  $recognizers = @()
  foreach ($recognizer in $collection) {
    $recognizers += [ordered]@{ name = $recognizer.Name; languages = @($recognizer.Languages) }
  }
  $info.inkRecognizers = $recognizers
} catch {
  $info.inkError = $_.Exception.Message
}
[System.IO.File]::WriteAllText(${psQuote(outputPath)}, ($info | ConvertTo-Json -Depth 6 -Compress), (New-Object System.Text.UTF8Encoding($false)))
Write-Output 'OK'
`
}

/**
 * 图片 OCR 脚本：从内存流解码图片（WinRT 的 StorageFile 在未打包应用中无权访问任意路径），
 * 识别结果以 UTF-8 写入文件，避免 PowerShell 控制台编码把中文变成乱码。
 */
function buildImageRecognizeScript(
  imagePath: string,
  outputPath: string,
  language: string
): string {
  return `
$ErrorActionPreference = 'Stop'
[void][System.Reflection.Assembly]::LoadWithPartialName('System.Runtime.WindowsRuntime')
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]
function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  [void]$netTask.Wait(-1)
  $netTask.Result
}
[void][Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage, ContentType = WindowsRuntime]
[void][Windows.Storage.Streams.DataWriter, Windows.Storage, ContentType = WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
[void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
$bytes = [System.IO.File]::ReadAllBytes(${psQuote(imagePath)})
$stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
$writer = New-Object Windows.Storage.Streams.DataWriter $stream
$writer.WriteBytes($bytes)
[void](Await ($writer.StoreAsync()) ([uint32]))
[void]$writer.FlushAsync()
$stream.Seek(0)
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$engine = $null
$languageTag = ${psQuote(language)}
if ($languageTag -ne '') {
  $language = New-Object Windows.Globalization.Language $languageTag
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
}
if ($null -eq $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
if ($null -eq $engine) { throw 'No OCR language available' }
$result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
$text = ($result.Lines | ForEach-Object { $_.Text }) -join "\`n"
[System.IO.File]::WriteAllText(${psQuote(outputPath)}, $text, (New-Object System.Text.UTF8Encoding($false)))
Write-Output 'OK'
`
}

/**
 * 手写识别脚本：读取笔画 JSON，按行创建 Microsoft.Ink 笔画，逐行识别，
 * 结果以 UTF-8 写入文件。中文手写识别器来自系统自带的 Tablet PC 组件。
 */
function buildHandwritingScript(jsonPath: string, outputPath: string): string {
  return `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$inkRoot = Join-Path $env:WINDIR 'assembly\\GAC_MSIL\\Microsoft.Ink'
$inkDll = Get-ChildItem -Path $inkRoot -Recurse -Filter 'Microsoft.Ink.dll' -ErrorAction SilentlyContinue | Select-Object -First 1
if ($null -eq $inkDll) { throw 'Microsoft.Ink 组件不可用' }
Add-Type -Path $inkDll.FullName
$payload = (Get-Content -Raw -Encoding UTF8 ${psQuote(jsonPath)}) | ConvertFrom-Json
$collection = New-Object Microsoft.Ink.Recognizers
# 依次尝试：设置的语言 → 简体中文 → 系统默认，取第一条有实际文字的识别结果
$candidateIds = @()
if ([int]$payload.lcid -gt 0) { $candidateIds += [int]$payload.lcid }
$candidateIds += 0x0804
$candidateIds += 0
$recognizers = @()
foreach ($lcid in $candidateIds) {
  $candidate = $null
  if ($lcid -eq 0) {
    try { $candidate = $collection.GetDefaultRecognizer() } catch { }
  } else {
    try { $candidate = $collection.GetDefaultRecognizer($lcid) } catch { }
  }
  if ($null -eq $candidate) { continue }
  if (($recognizers | Where-Object { $_.Id -eq $candidate.Id }).Count -gt 0) { continue }
  $recognizers += $candidate
}
if ($recognizers.Count -eq 0) { throw '没有可用的手写识别器' }
$bestText = ''
foreach ($recognizer in $recognizers) {
  $texts = New-Object System.Collections.Generic.List[string]
  foreach ($line in @($payload.lines)) {
    $ink = New-Object Microsoft.Ink.Ink
    foreach ($stroke in @($line)) {
      $points = @($stroke)
      if ($points.Count -lt 1) { continue }
      if ($points.Count -eq 1) { $points = @($points[0], $points[0]) }
      $array = New-Object 'System.Drawing.Point[]' $points.Count
      $index = 0
      foreach ($point in $points) {
        $array[$index] = New-Object System.Drawing.Point ([int]([double]$point[0] * 2000.0)), ([int]([double]$point[1] * 2000.0))
        $index++
      }
      [void]$ink.Strokes.Add($ink.CreateStroke($array))
    }
    if ($ink.Strokes.Count -gt 0) {
      $context = $recognizer.CreateRecognizerContext()
      $context.Strokes = $ink.Strokes
      $status = [Microsoft.Ink.RecognitionStatus]::NoError
      $result = $context.Recognize([ref]$status)
      if ($null -ne $result -and -not [string]::IsNullOrWhiteSpace($result.TopString)) {
        $texts.Add($result.TopString.Trim())
      }
      $context.Dispose()
    }
  }
  $joined = ($texts -join "\`n")
  # 只含 *（表示无法识别的笔画）视为没有结果，换下一个识别器
  if (($joined -replace '[*＊\\s]', '').Length -gt 0) {
    $bestText = $joined
    break
  }
}
[System.IO.File]::WriteAllText(${psQuote(outputPath)}, $bestText, (New-Object System.Text.UTF8Encoding($false)))
Write-Output 'OK'
`
}

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp'
}

function mimeFromPath(filePath: string): string {
  return IMAGE_MIME[extname(filePath).toLowerCase()] ?? 'image/png'
}

/** 解析 `data:image/png;base64,...` */
export function parseImageDataUrl(dataUrl: string): { buffer: Buffer; mimeType: string } | null {
  const match = /^data:(image\/[a-z+.-]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(dataUrl.trim())
  if (!match) return null
  const buffer = Buffer.from(match[2], 'base64')
  if (buffer.length === 0) return null
  return { buffer, mimeType: match[1].toLowerCase() }
}

/** 从自定义接口的返回中尽量提取文本，兼容几种常见结构 */
export function extractOcrText(payload: unknown): string {
  if (typeof payload === 'string') return payload
  if (!payload || typeof payload !== 'object') return ''
  const record = payload as Record<string, unknown>
  if (typeof record.text === 'string') return record.text
  if (typeof record.result === 'string') return record.result
  if (record.data && typeof record.data === 'object') {
    const text = extractOcrText(record.data)
    if (text) return text
  }
  if (record.result && typeof record.result === 'object') {
    const text = extractOcrText(record.result)
    if (text) return text
  }
  if (Array.isArray(record.words_result)) {
    const lines = record.words_result
      .map((item) =>
        item &&
        typeof item === 'object' &&
        typeof (item as Record<string, unknown>).words === 'string'
          ? ((item as Record<string, unknown>).words as string)
          : ''
      )
      .filter((line) => line.length > 0)
    if (lines.length) return lines.join('\n')
  }
  return ''
}

export class OcrService {
  private system: OcrRuntimeInfo = { ...CHECKING_RUNTIME }
  private refreshing: Promise<OcrRuntimeInfo> | null = null
  /** 是否已经完成过一次检测（避免每次识别都为永久失败的能力反复检测） */
  private checked = false

  constructor(private readonly getSettings: () => AppSettings) {}

  systemInfo(): OcrRuntimeInfo {
    return this.system
  }

  /** 重新检测系统 OCR / 手写识别能力；并发调用共享同一次检测 */
  refresh(): Promise<OcrRuntimeInfo> {
    if (!this.refreshing) {
      this.refreshing = this.detectSystem().then(
        (info) => {
          this.system = info
          this.checked = true
          this.refreshing = null
          return info
        },
        (error) => {
          this.checked = true
          this.refreshing = null
          throw error
        }
      )
    }
    return this.refreshing
  }

  /** 首次识别前确保已经检测过（启动时的检测可能还在进行中） */
  private async ensureChecked(): Promise<void> {
    if (!this.checked) await this.refresh()
  }

  private async detectSystem(): Promise<OcrRuntimeInfo> {
    if (process.platform !== 'win32') {
      return {
        supported: false,
        languages: [],
        reason: '系统内置 OCR 仅在 Windows 上可用；可在设置中改用自定义 OCR 接口',
        handwriting: {
          supported: false,
          languages: [],
          reason: '手写识别仅 Windows 支持；可在设置中改用自定义 OCR 接口'
        }
      }
    }

    const dir = join(app.getPath('temp'), 'class-viewer-ocr')
    await mkdir(dir, { recursive: true })
    const id = randomUUID()
    const outputPath = join(dir, `${id}-detect.json`)
    try {
      let execError: Error | null = null
      try {
        await runPowerShell(buildDetectScript(outputPath), DETECT_TIMEOUT_MS)
      } catch (error) {
        execError = error instanceof Error ? error : new Error(String(error))
      }
      const raw = await readTextOrNull(outputPath)
      if (raw === null) {
        throw execError ?? new Error('系统 OCR 检测没有生成结果')
      }
      return parseOcrDetection(JSON.parse(raw))
    } catch (error) {
      const message = errorMessage(error)
      console.warn('[ocr] 系统能力检测失败', message)
      return {
        supported: false,
        languages: [],
        reason: `系统 OCR 初始化失败：${message}`,
        handwriting: {
          supported: false,
          languages: [],
          reason: `手写识别初始化失败：${message}`
        }
      }
    } finally {
      await rm(outputPath, { force: true })
    }
  }

  async recognizeDataUrl(dataUrl: string): Promise<OcrResult> {
    const parsed = parseImageDataUrl(dataUrl)
    if (!parsed) throw new Error('无法解析白板截图，请刷新后重试')
    return this.recognizeBuffer(parsed.buffer, parsed.mimeType)
  }

  /** 识别一页白板：手写笔画优先走手写识别，失败或为空时用图片 OCR 兜底 */
  async recognizeBoard(request: OcrBoardRequest): Promise<OcrResult> {
    // 选择自定义接口时，整页也交给接口识别
    if (this.getSettings().ocrEngine === 'custom') {
      return this.recognizeDataUrl(request.image)
    }
    await this.ensureChecked()
    let handwritingError: Error | null = null
    if (request.strokes.length > 0 && this.system.handwriting.supported) {
      try {
        const text = await this.recognizeHandwriting(request.strokes)
        if (text) {
          return {
            text,
            engine: 'system',
            method: 'handwriting',
            language: this.resolveSystemLanguage() || null
          }
        }
      } catch (error) {
        handwritingError = error instanceof Error ? error : new Error(String(error))
        console.warn('[ocr] 手写识别失败，改用图片识别', handwritingError.message)
      }
    }
    try {
      return await this.recognizeDataUrl(request.image)
    } catch (error) {
      if (handwritingError) {
        throw new Error(
          `手写识别与图片识别都没有结果：${handwritingError.message}；${errorMessage(error)}`,
          { cause: error }
        )
      }
      throw error
    }
  }

  async recognizeClipboard(): Promise<OcrResult> {
    const items = await clipboard.read()
    for (const item of items) {
      if (!item.types.includes('image/png')) continue
      const blob = await item.getType('image/png')
      if (typeof blob === 'string') continue
      const buffer = Buffer.from(await blob.arrayBuffer())
      if (buffer.length > 0) return this.recognizeBuffer(buffer, 'image/png')
    }
    throw new Error('剪贴板中没有图片，请先复制截图或照片')
  }

  async recognizeFromFile(parent: BrowserWindow | null): Promise<OcrFileResult> {
    const options = {
      title: '选择要识别的图片',
      properties: ['openFile' as const],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }]
    }
    const picked = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options)
    const filePath = picked.filePaths[0]
    if (picked.canceled || !filePath) return { canceled: true }

    const info = await stat(filePath)
    if (info.size > OCR_IMAGE_MAX_BYTES) {
      throw new Error(`图片超过 ${Math.round(OCR_IMAGE_MAX_BYTES / 1024 / 1024)} MB，请压缩后重试`)
    }
    const buffer = await readFile(filePath)
    const result = await this.recognizeBuffer(buffer, mimeFromPath(filePath))
    return { canceled: false, fileName: basename(filePath), ...result }
  }

  async recognizeBuffer(buffer: Buffer, mimeType: string): Promise<OcrResult> {
    if (buffer.length === 0) throw new Error('图片内容为空')
    if (buffer.length > OCR_IMAGE_MAX_BYTES) {
      throw new Error(`图片超过 ${Math.round(OCR_IMAGE_MAX_BYTES / 1024 / 1024)} MB，请压缩后重试`)
    }
    if (this.getSettings().ocrEngine === 'custom') {
      return this.recognizeWithCustom(buffer, mimeType)
    }
    await this.ensureChecked()
    return this.recognizeWithImage(buffer)
  }

  /** 实际使用的系统识别语言：优先设置项，其次简体中文，最后第一个可用语言 */
  private resolveSystemLanguage(): string {
    const wanted = this.getSettings().ocrLanguage.trim()
    if (wanted && this.system.languages.includes(wanted)) return wanted
    if (this.system.languages.includes('zh-Hans-CN')) return 'zh-Hans-CN'
    return this.system.languages[0] ?? ''
  }

  private async recognizeWithImage(buffer: Buffer): Promise<OcrResult> {
    const system = this.system
    if (process.platform !== 'win32' || !system.supported) {
      throw new Error(system.reason ?? '系统内置 OCR 不可用，可在设置中改用自定义 OCR 接口')
    }
    const dir = join(app.getPath('temp'), 'class-viewer-ocr')
    await mkdir(dir, { recursive: true })
    const id = randomUUID()
    const imagePath = join(dir, `${id}.img`)
    const outputPath = join(dir, `${id}.txt`)
    try {
      await writeFile(imagePath, buffer)
      const language = this.resolveSystemLanguage()
      let execError: Error | null = null
      try {
        await runPowerShell(
          buildImageRecognizeScript(imagePath, outputPath, language),
          SYSTEM_OCR_TIMEOUT_MS
        )
      } catch (error) {
        execError = error instanceof Error ? error : new Error(String(error))
      }
      const raw = await readTextOrNull(outputPath)
      if (raw === null) throw execError ?? new Error('系统 OCR 没有生成识别结果')
      const text = cleanOcrText(raw)
      if (!text) throw new Error('没有识别到文字：页面可能还是空白，或内容不清晰')
      return { text, engine: 'system', method: 'image', language: language || null }
    } finally {
      await Promise.all([rm(imagePath, { force: true }), rm(outputPath, { force: true })])
    }
  }

  private async recognizeHandwriting(strokes: OcrBoardRequest['strokes']): Promise<string> {
    if (process.platform !== 'win32') throw new Error('手写识别仅支持 Windows')
    const system = this.system
    if (!system.handwriting.supported) {
      throw new Error(system.handwriting.reason ?? 'Windows 手写识别不可用')
    }
    const dir = join(app.getPath('temp'), 'class-viewer-ocr')
    await mkdir(dir, { recursive: true })
    const id = randomUUID()
    const jsonPath = join(dir, `${id}-ink.json`)
    const outputPath = join(dir, `${id}-ink.txt`)
    const payload = buildHandwritingPayload(
      strokes,
      ocrLanguageToLcid(this.getSettings().ocrLanguage)
    )
    try {
      await writeFile(jsonPath, JSON.stringify(payload), 'utf8')
      let execError: Error | null = null
      try {
        await runPowerShell(buildHandwritingScript(jsonPath, outputPath), HANDWRITING_TIMEOUT_MS)
      } catch (error) {
        execError = error instanceof Error ? error : new Error(String(error))
      }
      const raw = await readTextOrNull(outputPath)
      if (raw === null) throw execError ?? new Error('手写识别没有生成识别结果')
      return cleanInkText(raw)
    } finally {
      await Promise.all([rm(jsonPath, { force: true }), rm(outputPath, { force: true })])
    }
  }

  private async recognizeWithCustom(buffer: Buffer, mimeType: string): Promise<OcrResult> {
    const settings = this.getSettings()
    const endpoint = settings.ocrEndpoint.trim()
    if (!endpoint) {
      throw new Error('还没有配置自定义 OCR 接口，请在设置中填写接口地址，或改用系统内置 OCR')
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), CUSTOM_OCR_TIMEOUT_MS)
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(settings.ocrApiKey ? { Authorization: `Bearer ${settings.ocrApiKey}` } : {})
        },
        body: JSON.stringify({
          image: buffer.toString('base64'),
          mimeType,
          language: settings.ocrLanguage || null
        }),
        signal: controller.signal
      })
      if (!response.ok) throw new Error(`接口返回 HTTP ${response.status}`)
      const payload: unknown = await response.json()
      const text = cleanOcrText(extractOcrText(payload))
      if (!text) {
        throw new Error('接口没有返回识别结果（响应需包含 text 字段，或 words_result 数组）')
      }
      return {
        text,
        engine: 'custom',
        method: 'custom',
        language: settings.ocrLanguage || null
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(`OCR 接口请求超时（${CUSTOM_OCR_TIMEOUT_MS / 1000} 秒）`, { cause: error })
      }
      const message = errorMessage(error)
      throw new Error(message.startsWith('接口') ? message : `自定义 OCR 识别失败：${message}`, {
        cause: error
      })
    } finally {
      clearTimeout(timer)
    }
  }
}
