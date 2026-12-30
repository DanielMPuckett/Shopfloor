import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { readDesign } from '../../../../shared/circuit/design'
import { itemProblem } from '../../../../shared/item-types'
import type { ToolActionOutcome } from '../../../../shared/tools'
import { importKicad } from '../import-kicad'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'kicad-import-'))
  cpSync(join(__dirname, '../../../../shared/circuit/kicad/__tests__/sensor-node'), join(dir, 'hardware'), { recursive: true })
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
const run = (options = {}): ToolActionOutcome => importKicad({ items: [], tasks: [], options: { file: 'hardware/sensor-node.kicad_sch', ...options }, cwd: dir }) as ToolActionOutcome

it('writes the schematic beside the original and passes it on', () => {
  const { passed, summary, measures, items } = run()
  expect({ passed, summary }).toEqual({ passed: true, summary: 'Imported "sensor-node". Not imported: Net class labels' })
  expect(measures).toContainEqual({ name: 'Parts', value: 21 })
  expect(readDesign(readFileSync(join(dir, 'hardware/sensor-node.circuit.yaml'), 'utf8')).name).toBe('sensor-node')
  expect(items?.[0]).toMatchObject({ type: 'circuit', value: { file: { path: 'hardware/sensor-node.circuit.yaml' } } })
  expect(itemProblem(items?.[0] ?? { type: 'circuit', value: null })).toBeNull()
})

it('doesn’t write over a schematic that a person changed', () => {
  run()
  expect(run().passed).toBe(true)
  writeFileSync(join(dir, 'hardware/sensor-node.circuit.yaml'), 'mine')
  expect(() => run()).toThrow('already there')
  expect(run({ replace: true }).passed).toBe(true)
})

it('stays inside the project', () => {
  expect(() => run({ to: '../x.circuit.yaml' })).toThrow('in this project')
  expect(() => run({ to: 'x.yaml' })).toThrow('.circuit.yaml')
  expect(() => run({ file: 'none.kicad_sch' })).toThrow('There is no file')
  // A sheet that names a file elsewhere
  const main = join(dir, 'hardware/sensor-node.kicad_sch')
  renameSync(join(dir, 'hardware/channel.kicad_sch'), join(dir, '../stray-channel.kicad_sch'))
  try {
    writeFileSync(main, readFileSync(main, 'utf8').replaceAll('"channel.kicad_sch"', '"../../stray-channel.kicad_sch"'))
    expect(() => run()).toThrow('outside')
  } finally {
    rmSync(join(dir, '../stray-channel.kicad_sch'))
  }
})
