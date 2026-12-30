import { mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { git } from '../../../git'
import { createSchematic, listSchematics, markOfSchematic, openSchematic, saveSchematic } from '../files'

let folder: string
beforeEach(async () => {
  folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'schematics-')))
  await git(folder, 'init', '-q')
})
afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))

describe('the schematics of a project', () => {
  it('get a file of their own, also with the same name', async () => {
    expect(createSchematic(folder, ' Motor driver ').file).toBe('circuits/motor-driver.circuit.yaml')
    expect(createSchematic(folder, 'Motor driver').file).toBe('circuits/motor-driver-2.circuit.yaml')
    writeFileSync(join(folder, 'broken.circuit.yaml'), 'format: 1\n')
    expect(await listSchematics(folder)).toEqual([
      { file: 'broken.circuit.yaml', name: 'broken', problem: expect.any(String) },
      { file: 'circuits/motor-driver-2.circuit.yaml', name: 'Motor driver' },
      { file: 'circuits/motor-driver.circuit.yaml', name: 'Motor driver' }
    ])
  })

  it('are not written over when somebody else changed them', () => {
    const { file, design, mark } = createSchematic(folder, 'Lamp')
    const second = saveSchematic(folder, file, { ...design, name: 'Lamp 2' }, mark)
    expect(second).toBe(markOfSchematic(folder, file))
    expect(saveSchematic(folder, file, { ...design, name: 'Lamp 3' }, mark)).toBeNull()
    expect(openSchematic(folder, file)).toMatchObject({ design: { name: 'Lamp 2' }, mark: second })
    // Unless the person chose to
    expect(saveSchematic(folder, file, { ...design, name: 'Lamp 3' })).not.toBeNull()
    expect(readFileSync(join(folder, file), 'utf8')).toContain('Lamp 3')
  })

  it('are never outside of it', () => {
    const { design } = createSchematic(folder, 'Lamp')
    expect(() => openSchematic(folder, '../other.circuit.yaml')).toThrow('not a schematic of this project')
    expect(() => saveSchematic(folder, 'package.json', design)).toThrow('not a schematic of this project')
    // Windows only lets administrators make links
    if (process.platform === 'win32') return
    symlinkSync(tmpdir(), join(folder, 'away'))
    expect(() => saveSchematic(folder, 'away/lamp.circuit.yaml', design)).toThrow('outside of the project')
  })
})
