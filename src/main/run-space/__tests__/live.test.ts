import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { RunSpaceEvent } from '../../../shared/run-space'
import type { runTool } from '../../tools/run-tool'
import { LiveRuns } from '../live'

let project: string
beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'live-test-'))
  writeFileSync(join(project, 'shopfloor.yaml'), '')
  mkdirSync(join(project, '.shopfloor/files/run-spaces'), { recursive: true })
})
afterEach(() => rmSync(project, { recursive: true, force: true, maxRetries: 5 }))

const start = { command: 'npm test', reset: false, items: [] }

it('tells what a run prints and how it ended, one run at a time for each project', async () => {
  const events: RunSpaceEvent[] = []
  let finish: (value: Awaited<ReturnType<typeof runTool>>) => void = () => undefined
  const tool = vi.fn<typeof runTool>((_tool, _action, _options, { onOutput }) => {
    onOutput?.('one ')
    onOutput?.('two')
    return new Promise((resolve) => (finish = resolve))
  })
  const live = new LiveRuns((_id, event) => events.push(event), tool)
  const ended = live.start('p', project, start)
  expect(() => live.start('p', project, start)).toThrow('running already')
  await vi.waitFor(() => expect(events).toEqual([{ type: 'output', text: 'one two' }]))
  live.stop('p')
  expect(tool.mock.calls[0][3].signal?.aborted).toBe(true)

  writeFileSync(join(project, '.shopfloor/files/run-spaces/r-1.json'), JSON.stringify({ command: 'npm test', limits: {}, startedAt: '2026-01-01T00:00:00Z', passed: true, output: 'one two', blocked: [], moreBlocked: 0 }))
  finish({ result: { tool: '', action: '', passed: true, summary: '', measures: [] }, items: [{ type: 'evidence', value: { file: { path: 'run-spaces/r-1.json' } } }] })
  await ended
  expect(events.at(-1)).toMatchObject({ type: 'ended', record: { id: 'r-1', passed: true } })
})

it('keeps why a command could not run, for a person who was on another page', async () => {
  const events: RunSpaceEvent[] = []
  const live = new LiveRuns((_id, event) => events.push(event), async () => ({ problem: 'bubblewrap is missing' }))
  await live.start('p', project, start)
  expect(events).toEqual([{ type: 'not-run', problem: 'bubblewrap is missing' }])
  if (process.platform !== 'win32') expect(await live.state('p', project)).toMatchObject({ running: null, notRun: 'bubblewrap is missing' })
})
