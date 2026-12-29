import { expect, it, vi } from 'vitest'

const openExternal = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('electron', () => ({ shell: { openExternal } }))

import { openLink } from '../open-link'

it('opens web pages only', () => {
  for (const url of ['file:///C:/Windows/System32/calc.exe', 'ms-msdt:/id', 'javascript:alert(1)', '\\\\host\\share']) openLink(url)
  expect(openExternal).not.toHaveBeenCalled()
  openLink('https://github.com/')
  openLink('http://localhost:3000')
  expect(openExternal.mock.calls).toEqual([['https://github.com/'], ['http://localhost:3000']])
})
