import { execFileSync } from 'child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { designText, emptyDesign } from '../../../../shared/circuit/design'
import { itemProblem } from '../../../../shared/item-types'
import type { PortItem } from '../../../../shared/pipeline-types'
import type { ToolActionOutcome } from '../../../../shared/tools'
import { checkWiringAction } from '../check-wiring'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'check-wiring-'))
  execFileSync('git', ['init', '-q'], { cwd: dir })
  cpSync(join(__dirname, '../../../../shared/circuit/kicad/__tests__/sensor-node'), join(dir, 'hardware'), { recursive: true })
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
const run = async (options = {}, items: PortItem[] = []): Promise<ToolActionOutcome> => checkWiringAction({ items, tasks: [], options, cwd: dir })
const save = (name: string, design = emptyDesign('Empty')): void => {
  mkdirSync(join(dir, 'circuits'), { recursive: true })
  writeFileSync(join(dir, name), designText(design))
}

it('doesn’t pass with errors, and hands them on', async () => {
  const { passed, summary, measures, items = [] } = await run({ file: 'hardware/sensor-node.kicad_sch' })
  expect({ passed, summary }).toEqual({ passed: false, summary: '2 errors and 1 warning in the wiring' })
  expect(measures?.slice(0, 3)).toEqual([
    { name: 'Errors', value: 2, ok: false },
    { name: 'Warnings', value: 1 },
    { name: 'Label without a pin, Main at 57.15, 86.36', value: 'The label "LOOSE" leads to no pin on this sheet. Put it on the wire of a pin, or delete it.', ok: false }
  ])
  expect(items.map((item) => item.type)).toEqual(['circuit', 'finding', 'finding'])
  expect(items.map(itemProblem)).toEqual([null, null, null])
})

it('hands on warnings too when none may be left', async () => {
  const { passed, items = [] } = await run({ file: 'hardware/sensor-node.kicad_sch', strict: true })
  expect(passed).toBe(false)
  expect(items.map((item) => (item.value as { severity?: string }).severity)).toEqual([undefined, 'high', 'high', 'medium'])
  expect(items.map(itemProblem)).toEqual([null, null, null, null])
})

it('checks what it received, or else every schematic of the project', async () => {
  save('circuits/one.circuit.yaml')
  save('circuits/two.circuit.yaml')
  expect(await run()).toMatchObject({ passed: true, summary: 'No problems in the wiring of 2 schematics' })
  expect(await run({}, [{ type: 'circuit', value: { name: 'One', file: { path: 'circuits/one.circuit.yaml' }, parts: [], nets: [] } }])).toMatchObject({ passed: true, summary: 'No problems in the wiring of circuits/one.circuit.yaml' })
})

it('says why it can’t check', async () => {
  await expect(run()).rejects.toThrow('no schematic')
  await expect(run({ file: 'none.circuit.yaml' })).rejects.toThrow('There is no file')
  await expect(run({ file: 'hardware/sensor-node.net' })).rejects.toThrow('not a schematic')
  await expect(run({}, [{ type: 'circuit', value: { name: 'One', parts: [], nets: [] } }])).rejects.toThrow('without a drawing')
})
