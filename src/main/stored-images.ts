import { mkdirSync, readFileSync, writeFileSync } from 'fs'
import { basename, extname, join } from 'path'

export interface ImageInput {
  name: string
  dataUrl: string
}

export interface StoredImage {
  name: string
  filePath: string
}

const MIME_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
}

/**
 * Writes images to `folder` in the project's `.shopfloor` folder, so that the
 * database holds only where they are. Images can share a name (every pasted
 * one is "image.png"), so the files are numbered.
 */
export function storeImages(projectPath: string, folder: string[], images: ImageInput[]): StoredImage[] {
  if (images.length === 0) return []
  const dir = join(projectPath, '.shopfloor', ...folder)
  mkdirSync(dir, { recursive: true })
  return images.map(({ name, dataUrl }, index) => {
    // A tool or a website chose the name, so it may not be a valid file name
    const fileName = basename(name.replaceAll('\\', '/')).replaceAll(/[^\p{L}\p{N}._ -]/gu, '_').slice(-80)
    const filePath = join(dir, `${index + 1}-${fileName}`)
    writeFileSync(filePath, Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'))
    return { name, filePath }
  })
}

/** A stored image as a data URL, for an <img>. */
export function readStoredImage(filePath: string): string {
  const mimeType = MIME_TYPES[extname(filePath).toLowerCase()] ?? 'image/png'
  return `data:${mimeType};base64,${readFileSync(filePath).toString('base64')}`
}
