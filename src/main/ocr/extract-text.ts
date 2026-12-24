import { recognize } from 'tesseract.js'
import { join } from 'path'
import { homedir } from 'os'
import type { RunContextImage } from '../../shared/provider-types'

// Cached language data lives outside the repo/app bundle so it survives
// updates and is shared across runs. The first OCR call downloads
// eng.traineddata (~4MB) from the Tesseract CDN into this directory; every
// call after that reads the local copy and makes no network request.
const TESSDATA_CACHE_DIR = join(homedir(), '.shopfloor', 'tessdata')

export async function extractTextFromImage(image: RunContextImage): Promise<string> {
  const buffer = Buffer.from(image.base64Data, 'base64')
  const { data } = await recognize(buffer, 'eng', { cachePath: TESSDATA_CACHE_DIR })
  return data.text.trim()
}

// Builds the text block appended to a prompt when a step's model doesn't
// support vision — OCR gives the model some signal from an attached image
// instead of the image being silently dropped.
export async function buildOcrFallbackText(images: RunContextImage[]): Promise<string> {
  const results = await Promise.all(
    images.map(async (image) => {
      const text = await extractTextFromImage(image)
      return text.length > 0
        ? `[OCR text extracted from attached image "${image.name}"]:\n${text}`
        : `[No text detected in attached image "${image.name}"]`
    })
  )
  return results.join('\n\n')
}
