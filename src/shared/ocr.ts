/**
 * OCR 相关的纯函数与常量。
 * 渲染进程（挂件）也会引用，因此这里不能依赖 Node / DOM / zod。
 */
import type { OcrRuntimeInfo, WhiteboardPoint } from './types'

/** OCR 文字最大长度（同时用于数据校验） */
export const OCR_TEXT_MAX = 4000
/** 送去识别的图片（base64 解码后）最大字节数 */
export const OCR_IMAGE_MAX_BYTES = 12 * 1024 * 1024
/** 图片 data URL 字符串的最大长度（base64 约为原始字节的 4/3） */
export const OCR_IMAGE_DATA_URL_MAX = Math.ceil((OCR_IMAGE_MAX_BYTES * 4) / 3) + 64

/** 允许送去识别的图片类型 */
export const OCR_IMAGE_DATA_URL_PATTERN =
  /^data:image\/(?:png|jpe?g|webp|bmp);base64,[A-Za-z0-9+/]+={0,2}$/

export function isOcrImageDataUrl(value: string): boolean {
  return value.length <= OCR_IMAGE_DATA_URL_MAX && OCR_IMAGE_DATA_URL_PATTERN.test(value)
}

/** 系统 OCR 语言标签的中文说明；未列出的直接显示标签 */
export const OCR_LANGUAGE_LABELS: Record<string, string> = {
  'zh-Hans-CN': '简体中文',
  'zh-Hans': '简体中文',
  'zh-Hant-TW': '繁体中文（台湾）',
  'zh-Hant-HK': '繁体中文（香港）',
  'en-US': '英语（美国）',
  'en-GB': '英语（英国）',
  'ja-JP': '日语',
  'ko-KR': '韩语'
}

export function ocrLanguageLabel(tag: string): string {
  return OCR_LANGUAGE_LABELS[tag] ?? tag
}

/** 识别语言标签 → Windows 语言 ID（LCID），用于手写识别选择识别器 */
const OCR_LANGUAGE_LCID: Record<string, number> = {
  'zh-Hans-CN': 0x0804,
  'zh-Hans': 0x0804,
  'zh-CN': 0x0804,
  'zh-Hant-TW': 0x0404,
  'zh-TW': 0x0404,
  'zh-Hant-HK': 0x0c04,
  'zh-HK': 0x0c04,
  'en-US': 0x0409,
  'en-GB': 0x0809,
  'ja-JP': 0x0411,
  'ko-KR': 0x0412
}

export function ocrLanguageToLcid(tag: string): number {
  return OCR_LANGUAGE_LCID[tag.trim()] ?? 0
}

/** 中日韩统一表意文字（含扩展 A 与兼容区） */
const CJK = '\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff'
/** 全角标点与 CJK 符号 */
const CJK_PUNCT = '\\u3000-\\u303f\\uff01-\\uff20\\uff3b-\\uff40\\uff5b-\\uff65'
const NO_SPACE_BEFORE = new RegExp(`(?<=[${CJK}${CJK_PUNCT}]) (?=[${CJK}${CJK_PUNCT}])`, 'g')

/** 把全角数字与全角字母转成半角，其余字符（含中文标点）保持不变 */
function toHalfWidthAscii(text: string): string {
  return text.replace(/[\uff10-\uff19\uff21-\uff3a\uff41-\uff5a]/g, (char) =>
    String.fromCharCode(char.charCodeAt(0) - 0xfee0)
  )
}

/**
 * 整理 OCR 原始输出：
 * - 统一换行、去掉零宽字符与控制字符；
 * - 逐行压缩空白，并去掉 Windows OCR 在汉字之间插入的空格；
 * - 丢弃空行（每行通常是一条作业）；
 * - 限制最大长度。
 */
export function cleanOcrText(raw: string): string {
  const lines = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) =>
      line
        .replace(/[\p{Cc}\u200b-\u200d\ufeff]/gu, '')
        .replace(/[\t\u3000 ]+/g, ' ')
        .trim()
    )
    .map((line) =>
      toHalfWidthAscii(line)
        .replace(NO_SPACE_BEFORE, '')
        .replace(/[ ]+([,.;:!?])/g, '$1')
        .trim()
    )
    .filter((line) => line.length > 0)
  return lines.join('\n').slice(0, OCR_TEXT_MAX).trim()
}

/**
 * 手写识别结果整理：`*` 表示识别器无法识别的笔画，直接丢弃。
 */
export function cleanInkText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[*＊]/g, '').trim())
    .filter((line) => line.length > 0)
    .join('\n')
    .slice(0, OCR_TEXT_MAX)
    .trim()
}

interface StrokeBox {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

function strokeBox(stroke: { points: readonly WhiteboardPoint[] }): StrokeBox | null {
  if (!stroke.points.length) return null
  let minX = 1
  let maxX = 0
  let minY = 1
  let maxY = 0
  for (const point of stroke.points) {
    if (point.x < minX) minX = point.x
    if (point.x > maxX) maxX = point.x
    if (point.y < minY) minY = point.y
    if (point.y > maxY) maxY = point.y
  }
  return { minX, maxX, minY, maxY }
}

/**
 * 把手写笔画按行分组，供手写识别器逐行识别。
 * 依据笔画的纵向重叠程度（同一行的汉字笔画通常大幅重叠）与横向间距判断，
 * 与具体字体大小无关，因此不需要固定阈值换算。
 */
export function groupStrokesIntoLines<S extends { points: readonly WhiteboardPoint[] }>(
  strokes: readonly S[]
): S[][] {
  interface Entry {
    stroke: S
    index: number
    box: StrokeBox
  }
  interface Line {
    top: number
    bottom: number
    left: number
    right: number
    height: number
    entries: Entry[]
  }

  const entries: Entry[] = []
  strokes.forEach((stroke, index) => {
    const box = strokeBox(stroke)
    if (box) entries.push({ stroke, index, box })
  })
  entries.sort((a, b) => a.box.minY - b.box.minY)

  const lines: Line[] = []
  for (const entry of entries) {
    const height = Math.max(0.001, entry.box.maxY - entry.box.minY)
    let target: Line | null = null
    let bestScore = -Infinity
    for (const line of lines) {
      const overlap = Math.min(entry.box.maxY, line.bottom) - Math.max(entry.box.minY, line.top)
      const lineHeight = Math.max(0.001, line.height)
      const verticalGap =
        overlap >= 0 ? 0 : Math.max(line.top - entry.box.maxY, entry.box.minY - line.bottom)
      const horizontalGap = Math.max(
        0,
        Math.max(line.left - entry.box.maxX, entry.box.minX - line.right)
      )
      const sameLine =
        overlap / Math.min(height, lineHeight) >= 0.3 ||
        verticalGap <= 0.4 * Math.min(height, lineHeight)
      if (!sameLine || horizontalGap > 0.4) continue
      const score = overlap / Math.min(height, lineHeight) - horizontalGap
      if (score > bestScore) {
        bestScore = score
        target = line
      }
    }
    if (target) {
      target.entries.push(entry)
      target.top = Math.min(target.top, entry.box.minY)
      target.bottom = Math.max(target.bottom, entry.box.maxY)
      target.left = Math.min(target.left, entry.box.minX)
      target.right = Math.max(target.right, entry.box.maxX)
      target.height = Math.max(0.001, target.bottom - target.top)
    } else {
      lines.push({
        top: entry.box.minY,
        bottom: entry.box.maxY,
        left: entry.box.minX,
        right: entry.box.maxX,
        height,
        entries: [entry]
      })
    }
  }

  return lines
    .sort((a, b) => a.top - b.top)
    .map((line) => line.entries.sort((a, b) => a.index - b.index).map((entry) => entry.stroke))
}

/**
 * 手写识别脚本读取的数据格式：`{ lcid, lines: [ [ [x, y], ... ], ... ] }`。
 * 行由 groupStrokesIntoLines 分组，坐标保持 0~1 归一化（脚本再缩放到 2000 像素）。
 */
export interface HandwritingPayload {
  lcid: number
  lines: Array<Array<Array<[number, number]>>>
}

export function buildHandwritingPayload(
  strokes: readonly { points: readonly WhiteboardPoint[] }[],
  lcid = 0
): HandwritingPayload {
  return {
    lcid,
    lines: groupStrokesIntoLines(strokes).map((line) =>
      line.map((stroke) => stroke.points.map((point): [number, number] => [point.x, point.y]))
    )
  }
}

/**
 * 解析主进程能力检测脚本的输出：
 * `{ ocrLanguages, ocrError, inkRecognizers: [{ name, languages }], inkError }`。
 * 手势识别器没有语言，直接忽略。
 */
export function parseOcrDetection(raw: unknown): OcrRuntimeInfo {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const ocrError =
    typeof data.ocrError === 'string' && data.ocrError.trim() ? data.ocrError.trim() : null
  const languages = Array.isArray(data.ocrLanguages)
    ? [
        ...new Set(
          data.ocrLanguages
            .filter((item): item is string => typeof item === 'string')
            .map((item) => item.replace(/^\uFEFF/, '').trim())
            .filter((item) => item.length > 0)
        )
      ]
    : []
  const supported = languages.length > 0
  const reason = supported
    ? null
    : ocrError
      ? `系统 OCR 不可用：${ocrError}`
      : 'Windows 没有可用的 OCR 语言包，请在系统设置中添加语言（含“OCR”）'

  const inkError =
    typeof data.inkError === 'string' && data.inkError.trim() ? data.inkError.trim() : null
  const handwritingLanguages = new Set<number>()
  let handwritingSupported = false
  if (Array.isArray(data.inkRecognizers)) {
    for (const item of data.inkRecognizers) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      const name = typeof record.name === 'string' ? record.name : ''
      // 手势识别器不识别文字，排除
      if (/gesture|手势/i.test(name)) continue
      const ids = Array.isArray(record.languages)
        ? record.languages.filter((id): id is number => typeof id === 'number')
        : []
      if (ids.length === 0) continue
      handwritingSupported = true
      for (const id of ids) handwritingLanguages.add(id)
    }
  }

  return {
    supported,
    languages,
    reason,
    handwriting: {
      supported: handwritingSupported,
      languages: [...handwritingLanguages],
      reason: handwritingSupported
        ? null
        : inkError
          ? `Windows 手写识别不可用：${inkError}`
          : '没有可用的 Windows 手写识别器，请在系统设置中添加中文语言与手写组件'
    }
  }
}
