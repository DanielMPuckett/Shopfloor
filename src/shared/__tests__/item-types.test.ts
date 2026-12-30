import { readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'
import { ITEM_VERSIONS, itemProblem, KNOWN_ITEM_TYPES, MAX_ITEM_BYTES, type ItemValue, type KnownItemType } from '../item-types'

const file = { path: 'out/data.bin' }
const at = '2026-12-29T14:00:00-06:00'

/** One small, right value for every type. A new type doesn't compile without one. */
const GOOD: { [T in KnownItemType]: ItemValue<T> } = {
  text: '',
  image: { name: 'a.png', file },
  pr: 'https://github.com/o/r/pull/1',
  'project-files': { files: [{ path: 'src/a.ts', change: 'added' }] },
  document: { name: 'Report', format: 'markdown', text: '# Hi' },
  task: { title: 'Fix the sensor', attachments: [{ id: 'a', name: 'Wiring', item: { type: 'text', value: 'x' }, from: { tool: 'Schematic editor', madeBy: 'You', at } }] },
  diagram: { name: 'Network', nodes: [{ id: 'a', label: 'Router' }] },
  design: { name: 'Home', kind: 'screen', file },
  video: { name: 'Demo', file },
  circuit: { name: 'Sensor', parts: [{ ref: 'R1' }], nets: [{ name: 'GND', pins: [{ ref: 'R1', pin: '1' }] }] },
  part: { id: 'resistor', version: 1, name: 'Resistor', pins: [{ number: '1', name: '', kind: 'passive' }] },
  board: { name: 'Sensor board', file },
  'logic-design': { name: 'Adder', language: 'verilog', files: [file] },
  firmware: { name: 'Blink', target: 'esp32', file },
  waveform: { name: 'Output', over: 'time', signals: [{ name: 'V(out)', points: [[0, 1]] }] },
  capture: { name: 'Handshake', kind: 'network', file },
  service: { name: 'API', address: 'http://localhost:3000' },
  host: { name: 'Printer', kind: 'network-device' },
  log: { name: 'Server', lines: [{ text: 'ready', at }] },
  metric: { name: 'CPU', points: [{ at, value: 3 }] },
  alert: { title: 'Down', severity: 'high', at },
  'test-run': { name: 'Unit', passed: 3, failed: 0 },
  finding: { title: 'Loose wire', severity: 'high', place: { part: 'R1' } },
  evidence: { name: 'Disk', source: 'laptop', at, file: { ...file, sha256: 'a'.repeat(64) } },
  case: { name: 'Lab', kind: 'engagement' },
  dataset: { name: 'Users', columns: [{ name: 'id' }], rows: [[1], [null]] },
  model: { name: 'Case', kind: '3d', file },
  package: { name: 'lib', version: '1.0.0', kind: 'library', files: [file] },
  'app-build': { name: 'App', platform: 'android', file },
  binary: { name: 'tool', file },
  'infra-plan': { name: 'Staging', changes: [{ action: 'create', resource: 'bucket' }] },
  'secret-ref': { name: 'deploy-key' }
}

const problem = (type: string, value: unknown, version?: number): string | null => itemProblem({ type, value, version })

describe('item types', () => {
  it('are the ones in the shared tool rules, each with a version', () => {
    const rules = readFileSync('docs/tools/how-tools-work.md', 'utf8')
    const listed = [...rules.matchAll(/^\| `([^`]+)`/gm)].map((m) => m[1])
    expect([...KNOWN_ITEM_TYPES].sort()).toEqual(listed.sort())
    expect(Object.values(ITEM_VERSIONS).every((v) => v >= 1)).toBe(true)
  })

  it.each(KNOWN_ITEM_TYPES)('%s: takes a right value and refuses a wrong one', (type) => {
    expect(problem(type, GOOD[type])).toBeNull()
    expect(problem(type, { nonsense: true })).toMatch(new RegExp(`${type} item has the wrong format`))
    expect(problem(type, null)).not.toBeNull()
  })

  it('let a developer’s own types hold anything', () => {
    expect(problem('invoice', { any: 'thing' })).toBeNull()
    expect(problem('toString', 1)).toBeNull()
  })

  it.each([
    ['circuit', { name: 'A', nets: [] }, '"parts" is missing'],
    ['circuit', { name: 'A', nets: [], parts: [{ ref: 5 }] }, '"parts[0].ref" must be text'],
    ['circuit', 'A', 'it must be an object'],
    ['finding', { title: 'A', severity: 'bad' }, '"severity" must be one of: info, low, medium, high, critical'],
    ['finding', { title: ' ', severity: 'low' }, '"title" is empty'],
    ['log', { name: 'A' }, 'it needs "lines" or "file"'],
    ['image', { name: 'a.png', mediaType: 'image/png' }, '"base64Data" is missing'],
    ['secret-ref', { name: 'key', value: 'hunter2' }, `it can't hold "value"`]
  ])('say what is wrong with a %s', (type, value, message) => {
    expect(problem(type, value)).toContain(message)
  })

  it('never repeat a secret in the message', () => {
    expect(problem('secret-ref', { name: 'key', value: 'hunter2' })).not.toContain('hunter2')
  })

  it('check what is attached to a task, at any depth', () => {
    const from = { tool: 'Agent', madeBy: 'Run 1', at }
    const inner = { title: 'Inner', attachments: [{ id: 'a', name: 'Bad', item: { type: 'finding', value: {} }, from }] }
    expect(problem('task', { title: 'Outer', attachments: [{ id: 'b', name: 'Task', item: { type: 'task', value: inner }, from }] })).toContain('"title" is missing')
  })

  it('refuse a format from a newer Shopfloor', () => {
    expect(problem('text', 'x', 2)).toMatch(/newer Shopfloor/)
    expect(problem('text', 'x', 1)).toBeNull()
  })

  it.each(['/etc/passwd', '../secret', 'a/../../b', 'C:/Users', 'c:x', '\\\\server\\share', 'a\\b', '', 'a\0b'])('do not link files outside the project: %j', (path) => {
    expect(problem('video', { name: 'V', file: { path } })).toMatch(/"file.path"/)
  })

  it('link files whose names only look like a way out', () => {
    expect(problem('video', { name: 'V', file: { path: 'a/..b/c...mp4', in: 'data' } })).toBeNull()
  })

  it('keep large data in files', () => {
    const lines = [{ text: 'x'.repeat(MAX_ITEM_BYTES) }]
    expect(problem('log', { name: 'Big', lines })).toMatch(/holds 1\.0 MB\. Save the data as a file and link it/)
    expect(problem('text', 'x'.repeat(MAX_ITEM_BYTES + 1))).toBeNull()
  })
})
