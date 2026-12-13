import { describe, expect, it } from 'vitest'
import type { WhiteboardStroke } from '@shared/types'
import {
  OCR_TEXT_MAX,
  buildHandwritingPayload,
  cleanInkText,
  cleanOcrText,
  groupStrokesIntoLines,
  isOcrImageDataUrl,
  ocrLanguageLabel,
  ocrLanguageToLcid,
  parseOcrDetection
} from '@shared/ocr'

describe('cleanOcrText', () => {
  it('去掉 Windows OCR 在汉字之间插入的空格，并保留中英之间的空格', () => {
    expect(cleanOcrText('数 学 作 业 P32 第 1 题')).toBe('数学作业 P32 第 1 题')
    expect(cleanOcrText('英 语 背 诵 Unit 3 单 词')).toBe('英语背诵 Unit 3 单词')
  })

  it('去掉汉字与全角标点之间的空格，保留标点本身', () => {
    expect(cleanOcrText('作 业 ， 完 成')).toBe('作业，完成')
    expect(cleanOcrText('请 交 作 业 。')).toBe('请交作业。')
  })

  it('统一换行、去掉空行与零宽字符，全角数字转半角', () => {
    expect(cleanOcrText('  第一行 \r\n\r\n 第二行\u200b  \r\n')).toBe('第一行\n第二行')
    expect(cleanOcrText('单 词 １ ２ ３')).toBe('单词 1 2 3')
  })

  it('限制最大长度，空白输入返回空字符串', () => {
    expect(cleanOcrText('x'.repeat(OCR_TEXT_MAX + 50))).toHaveLength(OCR_TEXT_MAX)
    expect(cleanOcrText('')).toBe('')
    expect(cleanOcrText('  \n\t\n ')).toBe('')
  })
})

describe('cleanInkText', () => {
  it('丢弃手写识别器的未识别标记与空行，保留逐行结果', () => {
    expect(cleanInkText('我\n* \n数学 作业\n')).toBe('我\n数学 作业')
    expect(cleanInkText('* *')).toBe('')
    expect(cleanInkText('  第一行  \r\n 第二行 ')).toBe('第一行\n第二行')
  })
})

describe('OCR 图片 data URL 校验', () => {
  it('接受常见图片格式，拒绝其他类型与纯文本', () => {
    expect(isOcrImageDataUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(true)
    expect(isOcrImageDataUrl('data:image/jpeg;base64,/9j/4AAQ')).toBe(true)
    expect(isOcrImageDataUrl('data:image/webp;base64,UklGRg==')).toBe(true)
    expect(isOcrImageDataUrl('data:text/plain;base64,aGVsbG8=')).toBe(false)
    expect(isOcrImageDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false)
    expect(isOcrImageDataUrl('not a data url')).toBe(false)
  })
})

describe('ocrLanguageLabel / ocrLanguageToLcid', () => {
  it('已知语言显示中文名，未知语言原样显示', () => {
    expect(ocrLanguageLabel('zh-Hans-CN')).toBe('简体中文')
    expect(ocrLanguageLabel('en-US')).toBe('英语（美国）')
    expect(ocrLanguageLabel('fr-FR')).toBe('fr-FR')
  })

  it('识别语言标签映射到 Windows LCID', () => {
    expect(ocrLanguageToLcid('zh-Hans-CN')).toBe(0x0804)
    expect(ocrLanguageToLcid('zh-Hant-TW')).toBe(0x0404)
    expect(ocrLanguageToLcid('en-US')).toBe(0x0409)
    expect(ocrLanguageToLcid('')).toBe(0)
    expect(ocrLanguageToLcid('fr-FR')).toBe(0)
  })
})

describe('parseOcrDetection', () => {
  it('解析图片 OCR 语言与手写识别器（忽略手势识别器）', () => {
    const info = parseOcrDetection({
      ocrLanguages: ['en-US', 'zh-Hans-CN'],
      ocrError: null,
      inkRecognizers: [
        { name: 'Microsoft English (US) Handwriting Recognizer', languages: [1033] },
        { name: 'Microsoft 中文(简体)手写识别器', languages: [4, 2052] },
        { name: 'Microsoft Gesture Recognizer', languages: [] }
      ],
      inkError: null
    })
    expect(info.supported).toBe(true)
    expect(info.languages).toEqual(['en-US', 'zh-Hans-CN'])
    expect(info.handwriting.supported).toBe(true)
    expect(info.handwriting.languages.sort((a, b) => a - b)).toEqual([4, 1033, 2052])
    expect(info.reason).toBeNull()
    expect(info.handwriting.reason).toBeNull()
  })

  it('两种能力都不可用时给出具体原因', () => {
    const info = parseOcrDetection({
      ocrLanguages: [],
      ocrError: 'OCR 组件损坏',
      inkRecognizers: [],
      inkError: 'Microsoft.Ink 组件不可用'
    })
    expect(info.supported).toBe(false)
    expect(info.reason).toContain('OCR 组件损坏')
    expect(info.handwriting.supported).toBe(false)
    expect(info.handwriting.reason).toContain('Microsoft.Ink 组件不可用')
  })

  it('没有错误信息时给出安装提示，坏数据不会抛异常', () => {
    const info = parseOcrDetection({})
    expect(info.supported).toBe(false)
    expect(info.reason).toContain('语言包')
    expect(info.handwriting.supported).toBe(false)
    expect(info.handwriting.reason).toContain('手写识别器')
    expect(() => parseOcrDetection(null)).not.toThrow()
  })
})

describe('groupStrokesIntoLines', () => {
  /** 生成一条由若干点组成的竖线，y 从 top 到 bottom */
  function stroke(x: number, top: number, bottom: number, points = 4): WhiteboardStroke {
    return {
      color: '#111111',
      width: 4,
      points: Array.from({ length: points }, (_, index) => ({
        x,
        y: top + ((bottom - top) * index) / (points - 1)
      }))
    }
  }

  it('同一行的笔画（纵向大幅重叠）合并成一行', () => {
    const strokes = [stroke(0.1, 0.2, 0.5), stroke(0.15, 0.22, 0.48), stroke(0.2, 0.25, 0.52)]
    const lines = groupStrokesIntoLines(strokes)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toHaveLength(3)
  })

  it('上下分开的两行笔画拆成两行，并保持每行的书写顺序', () => {
    const first = [stroke(0.1, 0.1, 0.3), stroke(0.2, 0.12, 0.32)]
    const second = [stroke(0.1, 0.5, 0.7), stroke(0.2, 0.52, 0.72)]
    const lines = groupStrokesIntoLines([...second, ...first])
    expect(lines).toHaveLength(2)
    expect(lines[0]).toEqual(first)
    expect(lines[1]).toEqual(second)
  })

  it('横向距离过远的笔画不会被并到同一行', () => {
    const lines = groupStrokesIntoLines([stroke(0.05, 0.3, 0.5), stroke(0.9, 0.32, 0.52)])
    expect(lines).toHaveLength(2)
  })

  it('空输入与单点笔画也能处理', () => {
    expect(groupStrokesIntoLines([])).toEqual([])
    const dot: WhiteboardStroke = {
      color: '#111111',
      width: 4,
      points: [{ x: 0.5, y: 0.5 }]
    }
    const lines = groupStrokesIntoLines([dot])
    expect(lines).toHaveLength(1)
    expect(lines[0][0]).toBe(dot)
  })

  it('生成手写识别脚本使用的数据格式：语言 + 逐行逐笔画的 [x, y]', () => {
    const strokes = [stroke(0.1, 0.1, 0.2), stroke(0.2, 0.6, 0.7)]
    const payload = buildHandwritingPayload(strokes, 0x0804)
    expect(payload.lcid).toBe(0x0804)
    expect(payload.lines).toHaveLength(2)
    expect(payload.lines[0][0][0]).toEqual([0.1, 0.1])
    expect(payload.lines[1][0][0]).toEqual([0.2, 0.6])
    // 可以被 JSON 序列化（主进程会写入临时文件交给 PowerShell 读取）
    expect(JSON.parse(JSON.stringify(payload))).toEqual(payload)
  })
})
