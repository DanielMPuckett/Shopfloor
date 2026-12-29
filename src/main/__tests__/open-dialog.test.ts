import { join } from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { showOpenDialog, showSaveDialog } = vi.hoisted(() => ({ showOpenDialog: vi.fn(), showSaveDialog: vi.fn() }))
vi.mock('electron', () => ({ dialog: { showOpenDialog, showSaveDialog } }))

import { pickPath, pickSavePath } from '../open-dialog'

describe('pickPath', () => {
  beforeEach(() => showOpenDialog.mockReset())

  it('starts in the folder of the last choice, also after a canceled one', async () => {
    const project = join('home', 'code', 'app')
    showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [project] })
    expect(await pickPath({ properties: ['openDirectory'] })).toBe(project)
    showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] })
    expect(await pickPath({ properties: ['openFile'] })).toBeNull()
    await pickPath({ properties: ['openFile'] })
    for (const call of [2, 3]) {
      expect(showOpenDialog).toHaveBeenNthCalledWith(call, {
        defaultPath: join('home', 'code'),
        properties: ['openFile']
      })
    }
  })
})

describe('pickSavePath', () => {
  it('suggests a name that every system allows', async () => {
    showSaveDialog.mockResolvedValue({ canceled: true, filePath: '' })
    expect(await pickSavePath('What is 1/2? A "start".sfcourse', {})).toBeNull()
    const [{ defaultPath }] = showSaveDialog.mock.calls[0] as [{ defaultPath: string }]
    expect(defaultPath.endsWith('What is 1 2 A start .sfcourse')).toBe(true)
  })
})
