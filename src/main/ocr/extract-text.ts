import { dirname, join } from 'path'
import { createWorker, OEM, type Worker } from 'tesseract.js'
import type { RunContextImage } from '../../shared/provider-types'

/** What the text recognition needs to know about English. It is part of the app, so nothing is downloaded. */
const LANGUAGE_DATA = join(dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int')

export class ImageTextError extends Error {
  constructor(imageName: string, options?: { cause: unknown }) {
    super(`Couldn't read the image "${imageName}". The file may be damaged. Attach it again, or use another one.`, options)
    this.name = 'ImageTextError'
  }
}

export async function extractTextFromImage(image: RunContextImage): Promise<string> {
  let worker: Worker | undefined
  try {
    // Without a handler, the library throws where nothing can catch it, and that stops the app.
    // A failed start is reported only there, so it also has to end the wait.
    return await new Promise<string>((resolve, reject) => {
      const options = { langPath: LANGUAGE_DATA, cacheMethod: 'none', errorHandler: reject }
      createWorker('eng', OEM.LSTM_ONLY, options)
        .then((started) => {
          worker = started
          return started.recognize(Buffer.from(image.base64Data, 'base64'))
        })
        .then(({ data }) => resolve(data.text.trim()))
        .catch(reject)
    })
  } catch (cause) {
    throw new ImageTextError(image.name, { cause })
  } finally {
    await worker?.terminate()
  }
}

/**
 * The text block for a prompt when a step's model can't see images. An image that can't be read
 * is named in `problems`, for the person, and in the text, so that the model knows it is missing.
 */
export async function buildOcrFallbackText(images: RunContextImage[]): Promise<{ text: string; problems: string[] }> {
  const problems: string[] = []
  const blocks = await Promise.all(
    images.map(async (image) => {
      try {
        const text = await extractTextFromImage(image)
        return text.length > 0
          ? `[OCR text extracted from attached image "${image.name}"]:\n${text}`
          : `[No text detected in attached image "${image.name}"]`
      } catch (err) {
        problems.push(err instanceof Error ? err.message : String(err))
        return `[Attached image "${image.name}" could not be read]`
      }
    })
  )
  return { text: blocks.join('\n\n'), problems }
}
