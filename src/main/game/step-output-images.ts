import { mkdirSync, writeFileSync, readFileSync } from 'fs'
import { join } from 'path'

// ---------------------------------------------------------------------------
// Persists images produced by a tool-call result (e.g. a Playwright MCP
// screenshot) the same way task-images.ts persists input image attachments:
// bytes decoded from the data URL and written to disk under the project's
// own runtime directory, with only the resulting path carried forward —
// never inline base64 in the database row.
// ---------------------------------------------------------------------------

export interface StepOutputImageInput {
  name: string
  dataUrl: string
}

export interface PersistedStepOutputImage {
  name: string
  filePath: string
}

function decodeDataUrl(dataUrl: string): Buffer {
  const commaIndex = dataUrl.indexOf(',')
  const base64 = commaIndex === -1 ? dataUrl : dataUrl.slice(commaIndex + 1)
  return Buffer.from(base64, 'base64')
}

function inferMimeType(filename: string): string {
  const ext = filename.slice(filename.lastIndexOf('.') + 1).toLowerCase()
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'webp':
      return 'image/webp'
    case 'gif':
      return 'image/gif'
    default:
      return 'image/png'
  }
}

export function saveStepOutputImages(
  projectPath: string,
  runId: string,
  messageId: string,
  images: StepOutputImageInput[]
): PersistedStepOutputImage[] {
  if (images.length === 0) return []

  const dir = join(projectPath, '.shopfloor', 'step-output-images', runId, messageId)
  mkdirSync(dir, { recursive: true })

  return images.map((image) => {
    const filePath = join(dir, image.name)
    writeFileSync(filePath, decodeDataUrl(image.dataUrl))
    return { name: image.name, filePath }
  })
}

/** Reads a persisted step-output image back into a data URL for rendering. */
export function readStepOutputImageAsDataUrl(filePath: string): string {
  const bytes = readFileSync(filePath)
  const mimeType = inferMimeType(filePath)
  return `data:${mimeType};base64,${bytes.toString('base64')}`
}
