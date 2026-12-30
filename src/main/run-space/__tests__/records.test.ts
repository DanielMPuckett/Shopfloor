import { execFileSync } from 'child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { BlockedAttempt } from '../../../shared/run-space'
import { projectOf } from '../../project-folder'
import { allowanceFor, listRecords, readRecord } from '../records'

let root: string
let project: string
let home: string
beforeAll(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'records-test-')))
  project = join(root, 'repo/app')
  home = join(root, 'home')
  for (const folder of [join(project, 'src'), join(project, '.shopfloor/files/run-spaces'), join(home, 'data')]) mkdirSync(folder, { recursive: true })
  execFileSync('git', ['init', '-q', join(root, 'repo')])
  writeFileSync(join(project, 'shopfloor.yaml'), 'run_space:\n  write: [src]\n')
  writeFileSync(join(home, 'data/a.csv'), '')
})
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))

const attempt = (target: string, detail: string, kind: BlockedAttempt['kind'] = 'file'): BlockedAttempt => ({ at: '2026-01-01T00:00:00Z', kind, target, detail, times: 1 })
const allow = (...args: Parameters<typeof attempt>): unknown => allowanceFor(project, attempt(...args), home)

it('offers the least that would allow an attempt', () => {
  expect(allow(join(home, 'data/a.csv'), 'Tried to read it')).toEqual({ list: 'read', entry: join('~', 'data/a.csv') })
  expect(allow(join(home, 'data/new/b.csv'), 'Tried to change it')).toEqual({ list: 'write', entry: join('~', 'data') })
  expect(allow(join(project, 'docs.md'), 'Tried to read it')).toBeNull()
  writeFileSync(join(project, 'docs.md'), '')
  expect(allow(join(project, 'docs.md'), 'Tried to change it')).toEqual({ list: 'write', entry: 'docs.md' })
  expect(allow('Example.com:80', 'host is not on the allow list', 'network')).toEqual({ list: 'network', entry: 'example.com:80' })
})

it('offers nothing for what has to stay blocked', () => {
  for (const file of ['shopfloor.yaml', '.shopfloor/files/x']) expect(allow(join(project, file), 'Tried to change it')).toBeNull()
  // The whole home, or refused although the folder is already on the list
  expect(allow(join(home, 'new.txt'), 'Tried to change it')).toBeNull()
  expect(allow(join(project, 'src/.mcp.json'), 'Tried to change it')).toBeNull()
  expect(allow('/var/run/docker.sock', 'Tried to connect to it')).toBeNull()
  expect(allow('192.0.2.1:22', 'Tried to connect without the proxy', 'network')).toBeNull()
  expect(allow('DNS', 'Looked up a name without the proxy', 'network')).toBeNull()
})

it('lists the runs newest first, and skips a damaged record', async () => {
  const saved = { command: 'npm test', limits: {}, startedAt: '2026-01-01T00:00:00Z', passed: false, output: 'x', exitCode: 1, blocked: [attempt('example.com:80', 'no', 'network')], moreBlocked: 2, gaps: [], seconds: 1, peakMemoryMb: 1 }
  const save = (id: string, text: string): void => writeFileSync(join(project, `.shopfloor/files/run-spaces/${id}.json`), text)
  save('2026-01-01-a', JSON.stringify(saved))
  save('2026-01-02-b', JSON.stringify({ ...saved, passed: true }))
  save('2026-01-03-c', '{"comm')
  expect(await listRecords(project)).toMatchObject([{ id: '2026-01-02-b', passed: true, tried: 3 }, { id: '2026-01-01-a', passed: false }])
  expect((await listRecords(project))[0]).not.toHaveProperty('output')
  expect(await readRecord(project, '2026-01-01-a')).toMatchObject({ output: 'x', blocked: [{ allow: { entry: 'example.com:80' } }], items: [{ type: 'log' }, { type: 'evidence', value: { file: { sha256: expect.any(String) } } }] })
  await expect(readRecord(project, '../../state')).rejects.toThrow('no such run')
})

it('takes the outer pipeline file for a project inside a repository', () => {
  mkdirSync(join(project, 'src/deep'), { recursive: true })
  writeFileSync(join(project, 'src/shopfloor.yaml'), 'run_space:\n  write: [/]\n')
  expect(projectOf(join(project, 'src/deep'))).toBe(project)
})
