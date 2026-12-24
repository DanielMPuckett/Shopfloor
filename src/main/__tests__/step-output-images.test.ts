import { describe, it, expect, afterEach } from 'vitest'
import { rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { saveStepOutputImages, readStepOutputImageAsDataUrl } from '../game/step-output-images'

describe('step-output-images', () => {
  const projectPath = join(tmpdir(), `sf-step-output-images-${Date.now()}`)

  afterEach(() => {
    rmSync(projectPath, { recursive: true, force: true })
  })

  it('persists images to disk and returns their file paths (store -> reload -> renderable)', () => {
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

    const persisted = saveStepOutputImages(projectPath, 'run-1', 'msg-1', [
      { name: 'shot.png', dataUrl: `data:image/png;base64,${pngBase64}` }
    ])

    expect(persisted).toEqual([{ name: 'shot.png', filePath: expect.stringContaining('shot.png') }])

    const reloaded = readStepOutputImageAsDataUrl(persisted[0].filePath)
    expect(reloaded).toBe(`data:image/png;base64,${pngBase64}`)
  })

  it('returns an empty array and writes nothing for no images', () => {
    expect(saveStepOutputImages(projectPath, 'run-1', 'msg-2', [])).toEqual([])
  })

  it('persists multiple images under distinct files for the same message', () => {
    const persisted = saveStepOutputImages(projectPath, 'run-1', 'msg-3', [
      { name: 'a.png', dataUrl: 'data:image/png;base64,AAAA' },
      { name: 'b.png', dataUrl: 'data:image/png;base64,BBBB' }
    ])

    expect(persisted).toHaveLength(2)
    expect(readStepOutputImageAsDataUrl(persisted[0].filePath)).toBe('data:image/png;base64,AAAA')
    expect(readStepOutputImageAsDataUrl(persisted[1].filePath)).toBe('data:image/png;base64,BBBB')
  })

  it('infers media type from the file extension when reloading', () => {
    const persisted = saveStepOutputImages(projectPath, 'run-1', 'msg-4', [
      { name: 'shot.jpg', dataUrl: 'data:image/jpeg;base64,ZmFrZQ==' }
    ])

    expect(readStepOutputImageAsDataUrl(persisted[0].filePath)).toBe('data:image/jpeg;base64,ZmFrZQ==')
  })
})
