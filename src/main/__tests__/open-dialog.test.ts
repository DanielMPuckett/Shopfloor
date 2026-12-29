import { join } from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const showOpenDialog = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({ dialog: { showOpenDialog } }))

import { pickPath } from '../open-dialog'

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
