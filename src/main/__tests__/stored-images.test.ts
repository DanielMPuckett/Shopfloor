import { describe, it, expect, afterEach } from 'vitest'
import { rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { readStoredImage, storeImages } from '../stored-images'

describe('stored images', () => {
  const projectPath = join(tmpdir(), `sf-step-output-images-${Date.now()}`)

  afterEach(() => {
    rmSync(projectPath, { recursive: true, force: true, maxRetries: 5 })
  })

  it('persists images to disk and returns their file paths (store -> reload -> renderable)', () => {
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

    const persisted = storeImages(projectPath, ['step-output-images', 'run-1', 'msg-1'], [
      { name: 'shot.png', dataUrl: `data:image/png;base64,${pngBase64}` }
    ])

    expect(persisted).toEqual([{ name: 'shot.png', filePath: expect.stringContaining('shot.png') }])

    const reloaded = readStoredImage(persisted[0].filePath)
    expect(reloaded).toBe(`data:image/png;base64,${pngBase64}`)
  })

  it('returns an empty array and writes nothing for no images', () => {
    expect(storeImages(projectPath, ['step-output-images', 'run-1', 'msg-2'], [])).toEqual([])
  })

  it('persists multiple images under distinct files for the same message', () => {
    const persisted = storeImages(projectPath, ['step-output-images', 'run-1', 'msg-3'], [
      { name: 'a.png', dataUrl: 'data:image/png;base64,AAAA' },
      { name: 'b.png', dataUrl: 'data:image/png;base64,BBBB' }
    ])

    expect(persisted).toHaveLength(2)
    expect(readStoredImage(persisted[0].filePath)).toBe('data:image/png;base64,AAAA')
    expect(readStoredImage(persisted[1].filePath)).toBe('data:image/png;base64,BBBB')
  })

  it('infers media type from the file extension when reloading', () => {
    const persisted = storeImages(projectPath, ['step-output-images', 'run-1', 'msg-4'], [
      { name: 'shot.jpg', dataUrl: 'data:image/jpeg;base64,ZmFrZQ==' }
    ])

    expect(readStoredImage(persisted[0].filePath)).toBe('data:image/jpeg;base64,ZmFrZQ==')
  })

  it('keeps every image that has the same name, and stays in its folder', () => {
    const names = ['image.png', 'image.png', '../../image.png', 'what?.png']
    const stored = storeImages(projectPath, ['task-images', 'task-1'], names.map((name, i) => ({ name, dataUrl: `data:image/png;base64,AAA${i}` })))
    const folder = join(projectPath, '.shopfloor', 'task-images', 'task-1')
    expect(stored.map(({ filePath }) => filePath)).toEqual(
      ['1-image.png', '2-image.png', '3-image.png', '4-what_.png'].map((name) => join(folder, name))
    )
    expect(readStoredImage(stored[1].filePath)).toBe('data:image/png;base64,AAA1')
  })
})
