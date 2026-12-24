import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { RunContextImage } from '@shared/provider-types'

const mockRecognize = vi.fn()
vi.mock('tesseract.js', () => ({
  recognize: (...args: unknown[]) => mockRecognize(...args)
}))

import { extractTextFromImage, buildOcrFallbackText } from '../ocr/extract-text'

const image: RunContextImage = { name: 'shot.png', mediaType: 'image/png', base64Data: 'ZmFrZS1wbmctYnl0ZXM=' }

describe('extractTextFromImage', () => {
  beforeEach(() => {
    mockRecognize.mockReset()
  })

  it('decodes base64 image data and returns the trimmed recognized text', async () => {
    mockRecognize.mockResolvedValue({ data: { text: '  hello world  \n' } })

    const text = await extractTextFromImage(image)

    expect(text).toBe('hello world')
    const [buffer, lang] = mockRecognize.mock.calls[0] as [Buffer, string]
    expect(Buffer.isBuffer(buffer)).toBe(true)
    expect(lang).toBe('eng')
  })
})

describe('buildOcrFallbackText', () => {
  beforeEach(() => {
    mockRecognize.mockReset()
  })

  it('labels extracted text with the source image name', async () => {
    mockRecognize.mockResolvedValue({ data: { text: 'hello world' } })

    const result = await buildOcrFallbackText([image])

    expect(result).toBe('[OCR text extracted from attached image "shot.png"]:\nhello world')
  })

  it('notes when no text was detected in an image', async () => {
    mockRecognize.mockResolvedValue({ data: { text: '   ' } })

    const result = await buildOcrFallbackText([image])

    expect(result).toBe('[No text detected in attached image "shot.png"]')
  })

  it('processes multiple images and joins their results', async () => {
    mockRecognize
      .mockResolvedValueOnce({ data: { text: 'first' } })
      .mockResolvedValueOnce({ data: { text: 'second' } })

    const second: RunContextImage = { name: 'other.png', mediaType: 'image/png', base64Data: 'YW5vdGhlcg==' }
    const result = await buildOcrFallbackText([image, second])

    expect(result).toBe(
      '[OCR text extracted from attached image "shot.png"]:\nfirst\n\n[OCR text extracted from attached image "other.png"]:\nsecond'
    )
  })
})
