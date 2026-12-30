import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { parse, stringify } from 'yaml'
import { checkWiringAction } from '../tools/schematic-editor/check-wiring'
import type { ToolActionOutcome } from '../../shared/tools'
import { SAMPLE_CIRCUIT, SAMPLE_LABEL, sampleFiles, samplePipeline } from '../../shared/sample-project'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sample-project-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))

const check = async (repair: (text: string) => string): Promise<ToolActionOutcome> => {
  const target = join(dir, SAMPLE_CIRCUIT)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, repair(String(sampleFiles()[SAMPLE_CIRCUIT])))
  return checkWiringAction({ items: [], tasks: [], options: { file: SAMPLE_CIRCUIT, strict: true }, cwd: dir })
}

it('has one mistake in its circuit, which correcting one word repairs', async () => {
  // Once, so that an agent can replace it without more of the text around it
  expect(String(sampleFiles()[SAMPLE_CIRCUIT]).split(SAMPLE_LABEL.wrong)).toHaveLength(2)
  expect(await check((text) => text)).toMatchObject({ passed: false, summary: '2 warnings in the wiring' })
  expect(await check((text) => text.replace(SAMPLE_LABEL.wrong, SAMPLE_LABEL.right))).toMatchObject({ passed: true })
})

it('goes back to the agent when the wiring check fails, and keeps that in the file', () => {
  const { nodes = [], edges = [] } = parse(stringify(samplePipeline('ollama/some'))) as ReturnType<typeof samplePipeline>
  const back = edges.find((e) => nodes.some((n) => n.rules.some((r) => r.loopBackEdgeId === e.id)))
  const nameOf = (id?: string): string | undefined => nodes.find((n) => n.id === id)?.name
  expect([nameOf(back?.sourceNodeId), nameOf(back?.targetNodeId)]).toEqual(['check the wiring', 'repair'])
  expect(nodes.find((n) => n.name === 'repair')?.step).toMatchObject({ model: 'ollama/some', tools: ['schematic-editor/check-wiring'] })
})
