import type Database from 'better-sqlite3'
import type { DebtCheck, DebtProblem, TechDebt } from '@shared/ipc-types'
import { runTool, type StaticAnalysisFinding } from './static-analysis'
import { projectTools } from './tooling-resolver'

// ---------------------------------------------------------------------------
// A project's code problems, and how many there were at each check. The checks
// run after every finished run and from the Tech debt page.
// ---------------------------------------------------------------------------

/** As many checks as the page's trend shows. */
const CHECKS_SHOWN = 60

interface ProblemRow {
  tool: string
  file: string
  rule: string
  severity: 'error' | 'warning'
  line: number
  count: number
  message: string
  since: number
}

/** One problem for each file and rule, as severe as its worst place. */
export function groupFindings(findings: StaticAnalysisFinding[]): Omit<DebtProblem, 'since'>[] {
  const problems = new Map<string, Omit<DebtProblem, 'since'>>()
  for (const { file, rule, severity, line, message } of findings) {
    const key = JSON.stringify([file, rule])
    const known = problems.get(key)
    if (known == null) {
      problems.set(key, { file, rule, severity, line, message, count: 1 })
    } else {
      known.count += 1
      if (severity === 'error') known.severity = 'error'
    }
  }
  return [...problems.values()]
}

const checking = new Map<string, Promise<DebtProblem[]>>()

/**
 * Checks the project's code and saves what it finds. The problems of a tool
 * that could not run stay as they were, and the check says that it failed.
 * Returns the problems that were not there before.
 */
export function checkTechDebt(db: Database.Database, projectPath: string): Promise<DebtProblem[]> {
  const going = checking.get(projectPath)
  if (going != null) return going
  const check = runCheck(db, projectPath).finally(() => checking.delete(projectPath))
  checking.set(projectPath, check)
  return check
}

async function runCheck(db: Database.Database, projectPath: string): Promise<DebtProblem[]> {
  const { tools } = projectTools(db, projectPath)
  if (tools.length === 0) return []
  const results = await Promise.all(tools.map(async (tool) => ({ tool, result: await runTool(projectPath, tool) })))

  const now = Date.now()
  const added: DebtProblem[] = []
  const failures: DebtCheck['failures'] = []
  const count = { error: 0, warning: 0 }
  db.transaction(() => {
    // A tool that the project no longer uses can't tell when its problems are gone
    db.prepare(`DELETE FROM debt_problems WHERE tool NOT IN (${tools.map(() => '?').join(', ')})`).run(...tools.map((t) => t.language))
    for (const { tool, result } of results) {
      if (!result.ok) {
        failures.push({ command: tool.command, reason: result.reason })
        continue
      }
      const before = new Map(
        (db.prepare('SELECT * FROM debt_problems WHERE tool = ?').all(tool.language) as ProblemRow[]).map((row) => [JSON.stringify([row.file, row.rule]), row.since])
      )
      db.prepare('DELETE FROM debt_problems WHERE tool = ?').run(tool.language)
      for (const { severity } of result.findings) count[severity] += 1
      for (const found of groupFindings(result.findings)) {
        const since = before.get(JSON.stringify([found.file, found.rule]))
        const problem = { ...found, since: since ?? now }
        if (since == null) added.push(problem)
        db.prepare(
          `INSERT INTO debt_problems (tool, file, rule, severity, line, count, message, since)
           VALUES (@tool, @file, @rule, @severity, @line, @count, @message, @since)`
        ).run({ tool: tool.language, ...problem })
      }
    }
    db.prepare('INSERT INTO debt_checks (checked_at, errors, warnings, failures) VALUES (?, ?, ?, ?)').run(
      now, count.error, count.warning, JSON.stringify(failures)
    )
  })()
  return added
}

export function getTechDebt(db: Database.Database, projectPath: string): TechDebt {
  const problems = db.prepare('SELECT * FROM debt_problems ORDER BY severity, count DESC, file, rule').all() as ProblemRow[]
  const checks = db.prepare('SELECT * FROM debt_checks ORDER BY id DESC LIMIT ?').all(CHECKS_SHOWN) as Array<{
    checked_at: number
    errors: number
    warnings: number
    failures: string
  }>
  return {
    canCheck: projectTools(db, projectPath).tools.length > 0,
    problems: problems.map(({ file, rule, severity, line, count, message, since }) => ({ file, rule, severity, line, count, message, since })),
    checks: checks.reverse().map((row) => ({
      at: row.checked_at,
      errors: row.errors,
      warnings: row.warnings,
      failures: JSON.parse(row.failures) as DebtCheck['failures']
    }))
  }
}
