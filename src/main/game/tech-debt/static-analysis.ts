import { spawn } from 'child_process'
import type { DetectedLanguage } from './language-detector'
import type { ToolingConfig } from './tooling-resolver'

export interface StaticAnalysisFinding {
  file: string
  line: number
  severity: 'error' | 'warning'
  rule: string
  message: string
}

// ---------------------------------------------------------------------------
// Execution — reuses the same shell-execution primitive runner.ts's
// run-shell/run-tests steps use (spawn with shell: true), except the exit
// code is ignored here: a non-zero exit from a linter means "findings exist",
// not "the command failed".
// ---------------------------------------------------------------------------

function execCommand(command: string, cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [], { shell: true, cwd })
    let stdout = ''

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString()
    })

    child.on('close', () => resolve(stdout))
    child.on('error', reject)
  })
}

// ---------------------------------------------------------------------------
// Per-tool output parsers — each takes the raw stdout from its resolved
// command and normalizes it to the shared StaticAnalysisFinding shape.
// Dispatched by DetectedLanguage since that's already known from tooling
// resolution, rather than sniffing the command string.
// ---------------------------------------------------------------------------

interface EslintMessage {
  line: number
  severity: 1 | 2
  ruleId: string | null
  message: string
}

interface EslintResult {
  filePath: string
  messages: EslintMessage[]
}

function parseEslintJson(output: string): StaticAnalysisFinding[] {
  let results: EslintResult[]
  try {
    results = JSON.parse(output) as EslintResult[]
  } catch {
    return []
  }

  return results.flatMap((result) =>
    result.messages.map((msg) => ({
      file: result.filePath,
      line: msg.line,
      severity: msg.severity === 2 ? ('error' as const) : ('warning' as const),
      rule: msg.ruleId ?? 'unknown',
      message: msg.message
    }))
  )
}

interface RuffFinding {
  filename: string
  code: string
  message: string
  location: { row: number }
}

function parseRuffJson(output: string): StaticAnalysisFinding[] {
  let results: RuffFinding[]
  try {
    results = JSON.parse(output) as RuffFinding[]
  } catch {
    return []
  }

  return results.map((finding) => ({
    file: finding.filename,
    line: finding.location.row,
    severity: 'warning' as const,
    rule: finding.code,
    message: finding.message
  }))
}

const GO_VET_LINE_PATTERN = /^(.+?):(\d+):\d+:\s*(.*)$/

function parseGoVetOutput(output: string): StaticAnalysisFinding[] {
  const findings: StaticAnalysisFinding[] = []
  for (const line of output.split('\n')) {
    const match = GO_VET_LINE_PATTERN.exec(line.trim())
    if (match == null) continue
    const [, file, lineNumber, message] = match
    findings.push({ file, line: Number.parseInt(lineNumber, 10), severity: 'warning', rule: 'vet', message })
  }
  return findings
}

const PARSERS_BY_LANGUAGE: Record<DetectedLanguage, (output: string) => StaticAnalysisFinding[]> = {
  javascript: parseEslintJson,
  typescript: parseEslintJson,
  python: parseRuffJson,
  go: parseGoVetOutput
}

export async function runStaticAnalysis(
  projectPath: string,
  config: ToolingConfig
): Promise<StaticAnalysisFinding[]> {
  const allFindings: StaticAnalysisFinding[] = []

  for (const tool of config.tools) {
    const output = await execCommand(tool.command, projectPath)
    allFindings.push(...PARSERS_BY_LANGUAGE[tool.language](output))
  }

  return allFindings
}
