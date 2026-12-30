import { realpathSync } from 'fs'
import { isAbsolute, relative } from 'path'
import { killTree, spawnTree } from '../process-tree'
import type { DetectedLanguage } from './language-detector'
import type { ToolingChoice } from './tooling-resolver'

export interface StaticAnalysisFinding {
  /** From the project's folder, with forward slashes. */
  file: string
  line: number
  severity: 'error' | 'warning'
  rule: string
  message: string
}

/** `reason` says why the tool could not check the code. That is not the same as finding nothing. */
export type ToolResult = { ok: true; findings: StaticAnalysisFinding[] } | { ok: false; reason: string }

const TIMEOUT_MINUTES = 5

interface Output {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
}

function execCommand(command: string, cwd: string): Promise<Output> {
  return new Promise((resolve, reject) => {
    const child = spawnTree(command, [], { shell: true, cwd })
    const output: Output = { code: null, stdout: '', stderr: '', timedOut: false }
    const timer = setTimeout(() => {
      output.timedOut = true
      killTree(child)
    }, TIMEOUT_MINUTES * 60_000)
    child.stdout?.on('data', (chunk: Buffer) => (output.stdout += chunk.toString()))
    child.stderr?.on('data', (chunk: Buffer) => (output.stderr += chunk.toString()))
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ ...output, code })
    })
    child.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
  })
}

// Each reads what its tool wrote, or returns null when that is not a result.

/** The list in the output. A script around the tool may write lines of its own first. */
function jsonList(output: string): unknown[] | null {
  for (const text of [output, output.slice(output.search(/^\[/m), output.lastIndexOf(']') + 1)]) {
    try {
      const value: unknown = JSON.parse(text)
      if (Array.isArray(value)) return value
    } catch {
      // Not this one
    }
  }
  return null
}

interface EslintResult {
  filePath: string
  messages: Array<{ line?: number; severity: 1 | 2; ruleId: string | null; message: string }>
}

function parseEslintJson({ stdout }: Output): StaticAnalysisFinding[] | null {
  const results = jsonList(stdout) as EslintResult[] | null
  return (
    results?.flatMap(({ filePath, messages }) =>
      messages.map((msg) => ({
        file: filePath,
        line: msg.line ?? 1,
        severity: msg.severity === 2 ? ('error' as const) : ('warning' as const),
        rule: msg.ruleId ?? 'eslint',
        message: msg.message
      }))
    ) ?? null
  )
}

interface RuffFinding {
  filename: string
  code: string | null
  message: string
  location: { row: number }
}

function parseRuffJson({ stdout }: Output): StaticAnalysisFinding[] | null {
  const results = jsonList(stdout) as RuffFinding[] | null
  return (
    results?.map((finding) => ({
      file: finding.filename,
      line: finding.location.row,
      severity: 'warning' as const,
      rule: finding.code ?? 'ruff',
      message: finding.message
    })) ?? null
  )
}

const GO_VET_LINE = /^(?:vet: )?(.+?\.go):(\d+):(?:\d+:)?\s*(.*)$/

// go vet writes what it finds to stderr
function parseGoVetOutput({ code, stdout, stderr }: Output): StaticAnalysisFinding[] | null {
  const findings: StaticAnalysisFinding[] = []
  for (const line of `${stdout}\n${stderr}`.split('\n')) {
    const match = GO_VET_LINE.exec(line.trim())
    if (match != null) findings.push({ file: match[1], line: Number(match[2]), severity: 'warning', rule: 'vet', message: match[3] })
  }
  return code !== 0 && findings.length === 0 ? null : findings
}

const PARSERS: Record<DetectedLanguage, (output: Output) => StaticAnalysisFinding[] | null> = {
  javascript: parseEslintJson,
  typescript: parseEslintJson,
  python: parseRuffJson,
  go: parseGoVetOutput
}

function fromProject(projectPath: string, file: string): string {
  let path = file
  if (isAbsolute(file)) {
    path = relative(projectPath, file)
    // Tools name the real folder, which is another one when the project is opened through a link
    if (path.startsWith('..')) path = relative(realpathSync(projectPath), file)
  }
  return path.replaceAll('\\', '/').replace(/^\.\//, '')
}

/** Runs one tool. A tool exits with an error when it finds something, so its output decides whether it worked. */
export async function runTool(projectPath: string, { language, command }: ToolingChoice): Promise<ToolResult> {
  let output: Output
  try {
    output = await execCommand(command, projectPath)
  } catch (err) {
    return { ok: false, reason: (err as Error).message }
  }
  if (output.timedOut) return { ok: false, reason: `Stopped after ${TIMEOUT_MINUTES} minutes without a result.` }
  const findings = PARSERS[language](output)
  if (findings == null) {
    if (/npx canceled due to missing packages/.test(output.stderr)) return { ok: false, reason: `This project doesn’t have the tool for "${command}". Install it in the project, then check again.` }
    const said = (output.stderr.trim() || output.stdout.trim()).slice(0, 2000)
    return { ok: false, reason: said || `It ended with code ${output.code} and no result.` }
  }
  return { ok: true, findings: findings.map((finding) => ({ ...finding, file: fromProject(projectPath, finding.file) })) }
}
