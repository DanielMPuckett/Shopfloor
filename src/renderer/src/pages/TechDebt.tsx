import * as React from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import type { TechDebt as TechDebtData } from '@shared/ipc-types'
import { DebtTrend } from '@components/DebtTrend'
import { Button } from '@components/ui/Button'
import { StateLabel } from '@components/ui/StateLabel'
import { errorReason } from '@renderer/lib/error-reason'
import { relativeTime } from '@renderer/lib/relative-time'
import { useAppStore } from '@stores/appStore'

const ROWS_AT_FIRST = 200

/** The problems that the project's linters find in its code, and whether there are more or fewer than before. */
export function TechDebt(): React.JSX.Element {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const project = useAppStore((s) => s.projects).find((p) => p.id === id)
  const path = project?.path
  const [debt, setDebt] = React.useState<TechDebtData | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [checking, setChecking] = React.useState(false)
  const [all, setAll] = React.useState(false)
  // An answer for a project that was left must not show in the next one
  const open = React.useRef(path)
  open.current = path

  React.useEffect(() => {
    setDebt(null)
    setError(null)
    setAll(false)
    setChecking(false)
    if (path == null) return
    let left = false
    window.shopfloor.techDebt.get(path).then(
      (result) => { if (!left) setDebt(result) },
      (err: unknown) => { if (!left) setError(errorReason(err, 'The problems could not be read.')) }
    )
    return () => { left = true }
  }, [path])

  async function check(): Promise<void> {
    if (path == null) return
    setChecking(true)
    setError(null)
    try {
      const result = await window.shopfloor.techDebt.check(path)
      if (open.current === path) setDebt(result)
    } catch (err) {
      if (open.current === path) setError(errorReason(err, 'The code could not be checked.'))
    } finally {
      if (open.current === path) setChecking(false)
    }
  }

  if (project == null) return <p className="p-6 text-sm text-text-muted">Project not found.</p>

  const last = debt?.checks.at(-1)
  const problems = debt?.problems ?? []

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-4 border-b border-border px-6 py-3">
        <h1 className="text-lg font-bold text-text">Tech debt</h1>
        {last != null && !checking && (
          <>
            <StateLabel state={last.failures.length > 0 ? 'failed' : 'done'} className="text-sm">
              {last.failures.length > 0 ? 'Check failed' : 'Checked'}
            </StateLabel>
            <span className="text-sm text-text-muted">{relativeTime(last.at)}</span>
          </>
        )}
        {checking && <StateLabel state="running" className="text-sm">Checking</StateLabel>}
        <span className="flex-1" />
        <Button variant="ghost" size="sm" onClick={() => navigate(`/projects/${project.id}/settings`)}>Change the checks</Button>
        <Button size="sm" disabled={debt?.canCheck !== true} loading={checking} onClick={() => { void check() }}>Check now</Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {error != null && <p role="alert" className="px-6 py-4 text-sm text-error">{error}</p>}
        {last?.failures.map(({ command, reason }) => (
          <section key={command} aria-label={`${command} failed`} className="border-b border-border px-6 py-4 text-sm">
            <h2 className="font-mono font-semibold text-text">{command}</h2>
            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-error">{reason}</pre>
          </section>
        ))}
        {debt != null && debt.checks.length > 1 && (
          <section className="border-b border-border px-6 py-4">
            <h2 className="mb-2 text-sm font-semibold text-text">Problems at each check</h2>
            <DebtTrend checks={debt.checks} />
          </section>
        )}
        {debt != null && problems.length === 0 && (last == null || last.failures.length === 0) && (
          <p className="px-6 py-4 text-sm text-text-muted">
            {last != null ? 'No problems found.' : debt.canCheck ? 'Not checked yet.' : 'This project has no JavaScript, TypeScript, Python or Go to check.'}
          </p>
        )}
        {problems.length > 0 && (
          <table className="w-full text-left text-sm">
            <thead className="text-text-muted">
              <tr className="border-b border-border">
                <th className="py-2 pl-6 pr-4 font-medium">Problem</th>
                <th className="px-4 py-2 font-medium">Where</th>
                <th className="px-4 py-2 text-right font-medium">Times</th>
                <th className="py-2 pl-4 pr-6 font-medium">Since</th>
              </tr>
            </thead>
            <tbody>
              {problems.slice(0, all ? undefined : ROWS_AT_FIRST).map(({ file, rule, line, count, message, severity, since }) => (
                <tr key={`${file} ${rule}`} className="border-b border-border align-top">
                  <td className="py-2.5 pl-6 pr-4">
                    <span className="block text-text">{message}</span>
                    <span className="text-text-muted">{severity === 'error' ? 'Error' : 'Warning'}, {rule}</span>
                  </td>
                  <td className="break-all px-4 py-2.5 font-mono text-text">{file}:{line}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-text">{count}</td>
                  <td className="whitespace-nowrap py-2.5 pl-4 pr-6 text-text-muted">{relativeTime(since)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!all && problems.length > ROWS_AT_FIRST && (
          <Button variant="ghost" size="sm" className="m-4" onClick={() => setAll(true)}>Show all {problems.length.toLocaleString()}</Button>
        )}
      </div>
    </div>
  )
}
