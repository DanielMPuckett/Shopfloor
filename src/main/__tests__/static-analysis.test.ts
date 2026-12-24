import { describe, it, expect, vi, afterEach } from 'vitest'
import { EventEmitter } from 'events'
import { runStaticAnalysis } from '../game/tech-debt/static-analysis'
import type { ToolingConfig } from '../game/tech-debt/tooling-resolver'

const mockSpawn = vi.fn()

vi.mock('child_process', () => ({
  spawn: (...args: unknown[]) => mockSpawn(...args)
}))

function fakeChild(stdout: string): EventEmitter & { stdout: EventEmitter } {
  const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter }
  child.stdout = new EventEmitter()
  queueMicrotask(() => {
    if (stdout.length > 0) child.stdout.emit('data', Buffer.from(stdout))
    child.emit('close', 1)
  })
  return child
}

describe('runStaticAnalysis', () => {
  afterEach(() => {
    mockSpawn.mockReset()
  })

  it('invokes the resolved command for each detected tool, cwd set to the project path', async () => {
    mockSpawn.mockImplementation(() => fakeChild('[]'))
    const config: ToolingConfig = { tools: [{ language: 'python', command: 'ruff check . --output-format json' }] }

    await runStaticAnalysis('/tmp/project', config)

    expect(mockSpawn).toHaveBeenCalledWith('ruff check . --output-format json', [], {
      shell: true,
      cwd: '/tmp/project'
    })
  })

  it('normalizes fixture ESLint JSON output into the shared findings shape', async () => {
    const eslintOutput = JSON.stringify([
      {
        filePath: '/tmp/project/src/index.ts',
        messages: [
          { line: 12, severity: 2, ruleId: 'no-unused-vars', message: "'x' is defined but never used." },
          { line: 20, severity: 1, ruleId: 'no-console', message: 'Unexpected console statement.' }
        ]
      }
    ])
    mockSpawn.mockImplementation(() => fakeChild(eslintOutput))
    const config: ToolingConfig = { tools: [{ language: 'typescript', command: 'npx eslint . --format json' }] }

    const findings = await runStaticAnalysis('/tmp/project', config)

    expect(findings).toEqual([
      {
        file: '/tmp/project/src/index.ts',
        line: 12,
        severity: 'error',
        rule: 'no-unused-vars',
        message: "'x' is defined but never used."
      },
      {
        file: '/tmp/project/src/index.ts',
        line: 20,
        severity: 'warning',
        rule: 'no-console',
        message: 'Unexpected console statement.'
      }
    ])
  })

  it('normalizes fixture ruff JSON output into the shared findings shape', async () => {
    const ruffOutput = JSON.stringify([
      {
        filename: '/tmp/project/app.py',
        code: 'F401',
        message: "'os' imported but unused",
        location: { row: 3, column: 1 }
      }
    ])
    mockSpawn.mockImplementation(() => fakeChild(ruffOutput))
    const config: ToolingConfig = { tools: [{ language: 'python', command: 'ruff check . --output-format json' }] }

    const findings = await runStaticAnalysis('/tmp/project', config)

    expect(findings).toEqual([
      {
        file: '/tmp/project/app.py',
        line: 3,
        severity: 'warning',
        rule: 'F401',
        message: "'os' imported but unused"
      }
    ])
  })

  it('normalizes fixture go vet text output into the shared findings shape', async () => {
    const vetOutput = './main.go:10:2: unreachable code\n'
    mockSpawn.mockImplementation(() => fakeChild(vetOutput))
    const config: ToolingConfig = { tools: [{ language: 'go', command: 'go vet ./...' }] }

    const findings = await runStaticAnalysis('/tmp/project', config)

    expect(findings).toEqual([
      { file: './main.go', line: 10, severity: 'warning', rule: 'vet', message: 'unreachable code' }
    ])
  })

  it('aggregates findings across multiple tools in one call', async () => {
    let call = 0
    mockSpawn.mockImplementation(() => {
      call += 1
      return call === 1 ? fakeChild('[]') : fakeChild('./main.go:1:1: bad\n')
    })
    const config: ToolingConfig = {
      tools: [
        { language: 'typescript', command: 'npx eslint . --format json' },
        { language: 'go', command: 'go vet ./...' }
      ]
    }

    const findings = await runStaticAnalysis('/tmp/project', config)

    expect(findings).toEqual([{ file: './main.go', line: 1, severity: 'warning', rule: 'vet', message: 'bad' }])
  })

  it('returns no findings, not a thrown error, when a tool produces unparseable output', async () => {
    mockSpawn.mockImplementation(() => fakeChild('not json at all'))
    const config: ToolingConfig = { tools: [{ language: 'typescript', command: 'npx eslint . --format json' }] }

    const findings = await runStaticAnalysis('/tmp/project', config)

    expect(findings).toEqual([])
  })
})
