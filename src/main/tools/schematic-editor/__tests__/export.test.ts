import { execFileSync } from 'child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { designText, emptyDesign } from '../../../../shared/circuit/design'
import { itemProblem } from '../../../../shared/item-types'
import type { ToolActionOutcome } from '../../../../shared/tools'
import { connectionsOf, exportAction } from '../export'
import { designPdf } from '../pdf'
import { openKicad } from '../import-kicad'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'export-'))
  execFileSync('git', ['init', '-q'], { cwd: dir })
  cpSync(join(__dirname, '../../../../shared/circuit/kicad/__tests__/sensor-node'), join(dir, 'original'), { recursive: true })
  writeFileSync(join(dir, 'node.circuit.yaml'), designText(openKicad(join(dir, 'original/sensor-node.kicad_sch')).design))
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
const run = async (options = {}): Promise<ToolActionOutcome> => exportAction({ items: [], tasks: [], options, cwd: dir })

it('writes everything, and an imported project keeps its connections', async () => {
  const { passed, items = [], measures } = await run()
  expect(passed).toBe(true)
  expect(items.map(itemProblem).filter(Boolean)).toEqual([])
  expect(measures?.[0]).toEqual({ name: 'KiCad project, node.circuit.yaml', value: 'Same connections', ok: true })
  const again = openKicad(join(dir, 'node-export/kicad/node.kicad_sch')).design
  expect(connectionsOf(again)).toEqual(connectionsOf(openKicad(join(dir, 'original/sensor-node.kicad_sch')).design))
  expect(readFileSync(join(dir, 'node-export/node.net'), 'utf8')).toContain('(net')
  expect(readFileSync(join(dir, 'node-export/node.svg'), 'utf8')).toMatch(/^<svg/)
  expect(readFileSync(join(dir, 'node-export/node.pdf')).subarray(0, 5).toString()).toBe('%PDF-')
  // The same schematic gives the same files, and nothing is in the way
  await expect(run()).resolves.toMatchObject({ passed: true })
})

it('never writes over what a person changed, unless asked to', async () => {
  await run({ as: 'netlist', to: 'out' })
  expect(existsSync(join(dir, 'out/node.pdf'))).toBe(false)
  writeFileSync(join(dir, 'out/node.net'), 'mine')
  await expect(run({ as: 'netlist', to: 'out' })).rejects.toThrow('already there')
  expect(readFileSync(join(dir, 'out/node.net'), 'utf8')).toBe('mine')
  await run({ as: 'netlist', to: 'out', replace: true })
  expect(readFileSync(join(dir, 'out/node.net'), 'utf8')).not.toBe('mine')
})

it('says what it can’t do', async () => {
  await expect(run({ as: 'dxf' })).rejects.toThrow('can\'t be "dxf"')
  await expect(run({ to: '../elsewhere' })).rejects.toThrow('in this project')
})

it('has the letters of European languages in a PDF, and names the ones it hasn’t', async () => {
  const text = '10 kΩ ±5 % µF μF °C − × ² ³ äöüßéèêçñåøæœłąćęńóśźżčďěňřšťůžőűğışțâîăãõāēīūķļģ Привет'
  const design = emptyDesign('Letters')
  design.sheets['main'].notes.push({ text, at: [50, 50] })
  expect((await designPdf(design)).missing).toEqual([])
  design.sheets['main'].notes.push({ text: '電源', at: [50, 60] })
  expect((await designPdf(design)).missing).toEqual(['電', '源'])
})
