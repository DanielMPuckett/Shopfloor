import { readFileSync } from 'fs'
import { join } from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RunContextImage } from '@shared/provider-types'
import { buildOcrFallbackText, extractTextFromImage, ImageTextError } from '../ocr/extract-text'

// These read real images with the real text recognition, which has to work without the internet.

const sample = readFileSync(join(__dirname, 'fixtures', 'ocr-sample.png'))
const image = (name: string, content: Buffer): RunContextImage => ({
  name,
  mediaType: 'image/png',
  base64Data: content.toString('base64')
})
const good = image('error.png', sample)
const damaged = [
  image('cut-off.png', sample.subarray(0, 300)),
  image('not-an-image.png', Buffer.from('hello')),
  image('empty.png', Buffer.alloc(0))
]

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('extractTextFromImage', () => {
  it('reads a known image without using the network', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'))
    vi.stubGlobal('fetch', fetchMock)
    const text = await extractTextFromImage(good)
    expect(text).toContain('Payment failed: card expired')
    expect(text).toContain('48213')
    expect(fetchMock).not.toHaveBeenCalled()
  }, 30_000)

  it.each(damaged)('says which image is damaged: $name', async (bad) => {
    const error = await extractTextFromImage(bad).catch((err: unknown) => err)
    expect(error).toBeInstanceOf(ImageTextError)
    expect((error as Error).message).toContain(`Couldn't read the image "${bad.name}"`)
  }, 30_000)
})

describe('buildOcrFallbackText', () => {
  it('keeps the text of the good images, and reports the damaged one', async () => {
    const { text, problems } = await buildOcrFallbackText([damaged[0], good])
    expect(text).toMatch(/^\[Attached image "cut-off.png" could not be read\]\n\n\[OCR text extracted from attached image "error.png"\]:\nPayment failed/)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('cut-off.png')
  }, 30_000)
})
