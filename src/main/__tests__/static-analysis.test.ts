import { mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { DetectedLanguage } from '../tech-debt/language-detector'
import { runTool, type ToolResult } from '../tech-debt/static-analysis'

let dir: string
beforeEach(() => (dir = realpathSync(mkdtempSync(join(tmpdir(), 'shopfloor-lint-')))))
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))

/** Runs a real command that writes and exits as the linter would. */
function run(language: DetectedLanguage, { out = '', err = '', code = 0 }, folder = dir): Promise<ToolResult> {
  writeFileSync(join(dir, 'lint.cjs'), `process.stdout.write(${JSON.stringify(out)}); process.stderr.write(${JSON.stringify(err)}); process.exitCode = ${code}`)
  return runTool(folder, { language, command: 'node lint.cjs' })
}

const eslint = (file: string, messages: object[]): string => JSON.stringify([{ filePath: file, messages }])

describe('a tool', () => {
  it('reads ESLint', async () => {
    const out = eslint(join(dir, 'src', 'index.ts'), [
      { line: 12, severity: 2, ruleId: 'no-unused-vars', message: 'Unused.' },
      { line: 20, severity: 1, ruleId: 'no-console', message: 'Console.' },
      { severity: 1, ruleId: null, message: 'File ignored.' }
    ])
    expect(await run('typescript', { out, code: 1 })).toEqual({
      ok: true,
      findings: [
        { file: 'src/index.ts', line: 12, severity: 'error', rule: 'no-unused-vars', message: 'Unused.' },
        { file: 'src/index.ts', line: 20, severity: 'warning', rule: 'no-console', message: 'Console.' },
        { file: 'src/index.ts', line: 1, severity: 'warning', rule: 'eslint', message: 'File ignored.' }
      ]
    })
  })

  it('reads the result after the lines of a script around it', async () => {
    const out = `\n> demo@1.0.0 lint\n> eslint . --format json\n\n${eslint('a.js', [])}\n`
    expect(await run('javascript', { out })).toEqual({ ok: true, findings: [] })
  })

  it('reads ruff', async () => {
    const out = JSON.stringify([{ filename: join(dir, 'app.py'), code: 'F401', message: 'Unused import', location: { row: 3, column: 1 } }])
    expect(await run('python', { out, code: 1 })).toEqual({
      ok: true, findings: [{ file: 'app.py', line: 3, severity: 'warning', rule: 'F401', message: 'Unused import' }]
    })
  })

  it('reads go vet, which writes to stderr', async () => {
    const err = '# example\n./main.go:10:2: unreachable code\nvet: ./b.go:1:5: undefined: x\n'
    expect(await run('go', { err, code: 1 })).toEqual({
      ok: true,
      findings: [
        { file: 'main.go', line: 10, severity: 'warning', rule: 'vet', message: 'unreachable code' },
        { file: 'b.go', line: 1, severity: 'warning', rule: 'vet', message: 'undefined: x' }
      ]
    })
    expect(await run('go', {})).toEqual({ ok: true, findings: [] })
  })

  it.each<DetectedLanguage>(['typescript', 'python', 'go'])('that could not run has failed, instead of finding nothing (%s)', async (language) => {
    expect(await run(language, { err: 'No configuration found', code: 2 })).toEqual({ ok: false, reason: 'No configuration found' })
    expect(await run(language, { code: 3 })).toEqual({ ok: false, reason: 'It ended with code 3 and no result.' })
  })

  it('that is not installed has failed', async () => {
    expect(await runTool(dir, { language: 'python', command: 'no-such-linter-here .' })).toMatchObject({ ok: false, reason: expect.stringContaining('no-such-linter-here') })
    // As npx says it when it may not download anything
    expect(await run('typescript', { err: 'npm error npx canceled due to missing packages and no YES option: ["eslint@10.16.0"]', code: 1 })).toMatchObject({ ok: false, reason: expect.stringContaining('Install it in the project') })
  })

  it.skipIf(process.platform === 'win32')('names files from a project that is opened through a link', async () => {
    const link = `${dir}-link`
    symlinkSync(dir, link)
    try {
      const out = eslint(join(dir, 'a.ts'), [{ line: 1, severity: 2, ruleId: 'r', message: 'm' }])
      expect(await run('typescript', { out, code: 1 }, link)).toMatchObject({ findings: [{ file: 'a.ts' }] })
    } finally {
      rmSync(link)
    }
  })
})
