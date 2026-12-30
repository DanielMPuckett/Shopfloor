import * as React from 'react'
import { ExternalLink, X } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { IconButton } from '@components/ui/IconButton'
import { Input } from '@components/ui/Input'
import { NativeSelect } from '@components/ui/NativeSelect'
import { StateLabel, type WorkState } from '@components/ui/StateLabel'
import { errorReason } from '@renderer/lib/error-reason'
import { relativeTime } from '@renderer/lib/relative-time'
import { isDoneStage, LINK_KINDS, type BoardSetup, type LinkKind, type OnGithub, type TaskLink, type TaskRun } from '@shared/board'
import type { Task } from '@shared/ipc-types'

const REFRESH_MS = 2000
/** GitHub counts how often it is asked. */
const GITHUB_MS = 30_000

const ON_GITHUB: Record<OnGithub['state'], { state: WorkState; label: string }> = {
  open: { state: 'running', label: 'Open' },
  draft: { state: 'waiting', label: 'Draft' },
  merged: { state: 'done', label: 'Merged' },
  closed: { state: 'done', label: 'Closed' }
}

function useRepeated<T>(ask: () => Promise<T>, every: number, isAsked = true): { value: T | null; error: string | null } {
  const [value, setValue] = React.useState<T | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (!isAsked) return
    let isOver = false
    const refresh = (): void => void ask().then(
      (now) => { if (!isOver) { setValue(now); setError(null) } },
      (err: unknown) => { if (!isOver) setError(errorReason(err, 'No answer')) }
    )
    refresh()
    const timer = setInterval(refresh, every)
    return () => {
      isOver = true
      clearInterval(timer)
    }
  }, [ask, every, isAsked])
  return { value, error }
}

/** Everything that belongs to a task: its runs, bugs, pull requests, and the tasks it waits for. */
export function TaskWork({ task, board, tasks, onOpenRun, onOpenTask, onChanged }: {
  task: Task
  board: BoardSetup
  /** Of the whole project. */
  tasks: readonly Task[]
  onOpenRun: () => void
  onOpenTask: (task: Task) => void
  onChanged: () => void
}): React.JSX.Element {
  const api = window.shopfloor.board
  const { id, projectId } = task
  const [error, setError] = React.useState<string | null>(null)
  const { value: runs } = useRepeated(React.useCallback(() => window.shopfloor.board.runsOf(projectId, id), [projectId, id]), REFRESH_MS, task.started)
  const isOnGithub = task.sourceIssueUrl != null || (runs ?? []).some((r) => r.branch != null)
  const github = useRepeated(React.useCallback(() => window.shopfloor.board.onGithub(projectId, id), [projectId, id]), GITHUB_MS, isOnGithub)

  async function change(call: Promise<unknown>): Promise<boolean> {
    setError(null)
    try {
      await call
      onChanged()
      return true
    } catch (err) {
      setError(errorReason(err, 'The link could not be saved.'))
      return false
    }
  }
  const linked = (task.links ?? []).flatMap((link) => {
    const other = tasks.find((t) => t.id === link.taskId)
    return other != null ? [{ link, other }] : []
  })
  const row = ({ link, other }: (typeof linked)[number]): React.JSX.Element => (
    <LinkedTask key={link.kind + other.id} label={link.kind !== 'bug' ? LINK_KINDS.find((k) => k.id === link.kind)?.label : undefined} other={other} board={board}
      onOpen={() => onOpenTask(other)} onRemove={() => void change(api.unlinkTask(projectId, id, link))} />
  )

  return (
    <>
      {runs != null && runs.length > 0 && (
        <Group title="Runs" action={<Button size="sm" variant="ghost" onClick={onOpenRun}>Open run</Button>}>
          {runs.map((run) => <RunRow key={run.id} run={run} />)}
        </Group>
      )}
      {isOnGithub && (github.error != null || (github.value ?? []).length > 0) && (
        <Group title="On GitHub">
          {(github.value ?? []).map(({ kind, number, title, url, state }) => (
            <li key={url} className="flex items-center gap-3 py-1.5 text-sm">
              <a href={url} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-1.5 hover:underline">
                <span className="shrink-0 text-text-muted">{kind === 'pull' ? 'Pull request' : 'Issue'} {number}</span>
                <span className="truncate">{title}</span>
                <ExternalLink size={13} aria-label="Opens in the browser" className="shrink-0 text-text-muted" />
              </a>
              <StateLabel state={ON_GITHUB[state].state} className="ml-auto text-xs">{ON_GITHUB[state].label}</StateLabel>
            </li>
          ))}
          {github.error != null && <li role="status" className="py-1.5 text-sm text-warning [overflow-wrap:anywhere]">{github.error}</li>}
        </Group>
      )}
      <Group title="Bugs">
        {linked.filter(({ link }) => link.kind === 'bug').map(row)}
        <li><ReportBug onReport={(title) => change(api.reportBug(projectId, id, title))} /></li>
      </Group>
      <Group title="Linked tasks">
        {linked.filter(({ link }) => link.kind !== 'bug').map(row)}
        <li><AddLink others={tasks.filter((t) => t.id !== id)} onAdd={(link) => change(api.linkTask(projectId, id, link))} /></li>
      </Group>
      {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
    </>
  )
}

function Group({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }): React.JSX.Element {
  return (
    <section aria-label={title}>
      <div className="flex min-h-8 items-center justify-between">
        <h3 className="text-xs font-semibold text-text-muted">{title}</h3>
        {action}
      </div>
      <ul className="divide-y divide-border border-y border-border">{children}</ul>
    </section>
  )
}

function RunRow({ run }: { run: TaskRun }): React.JSX.Element {
  const at = run.completedAt ?? run.startedAt
  return (
    <li className="flex items-center gap-3 py-1.5 text-sm">
      <span className="min-w-0 truncate">{run.pipeline ?? 'Pipeline'}</span>
      {at != null && <span className="shrink-0 text-xs text-text-muted">{relativeTime(at)}</span>}
      {run.state === 'stopped'
        ? <StateLabel state="waiting" className="ml-auto text-xs">Stopped</StateLabel>
        : <StateLabel state={run.state} className="ml-auto text-xs" />}
    </li>
  )
}

function LinkedTask({ label, other, board, onOpen, onRemove }: { label?: string; other: Task; board: BoardSetup; onOpen: () => void; onRemove: () => void }): React.JSX.Element {
  const isDone = isDoneStage(board, other.stage)
  return (
    <li aria-label={other.title} className="flex items-center gap-3 py-0.5 text-sm">
      {label != null && <span className="w-24 shrink-0 text-xs text-text-muted">{label}</span>}
      <button type="button" onClick={onOpen} className="min-w-0 truncate py-1 text-left hover:underline">{other.title}</button>
      <StateLabel state={isDone ? 'done' : 'waiting'} className="ml-auto text-xs">{board.stages.find((s) => s.id === other.stage)?.name}</StateLabel>
      <IconButton icon={X} label={`Remove the link to ${other.title}`} onClick={onRemove} />
    </li>
  )
}

function ReportBug({ onReport }: { onReport: (title: string) => Promise<boolean> }): React.JSX.Element {
  const [title, setTitle] = React.useState('')
  return (
    <form className="flex items-center gap-2 py-2" onSubmit={(e) => {
      e.preventDefault()
      void onReport(title).then((isSaved) => isSaved && setTitle(''))
    }}>
      <div className="min-w-0 flex-1"><Input aria-label="New bug" placeholder="New bug" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      <Button type="submit" size="sm" variant="secondary" disabled={title.trim() === ''}>Add bug</Button>
    </form>
  )
}

function AddLink({ others, onAdd }: { others: readonly Task[]; onAdd: (link: TaskLink) => Promise<boolean> }): React.JSX.Element {
  const [kind, setKind] = React.useState<LinkKind>('blocked-by')
  const [taskId, setTaskId] = React.useState('')
  return (
    <form className="flex items-center gap-2 py-2" onSubmit={(e) => {
      e.preventDefault()
      void onAdd({ kind, taskId }).then((isSaved) => isSaved && setTaskId(''))
    }}>
      <NativeSelect aria-label="How it is linked" value={kind} onChange={(e) => setKind(e.target.value as LinkKind)}>
        {LINK_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
      </NativeSelect>
      <div className="min-w-0 flex-1">
        <NativeSelect className="w-full" aria-label="Task to link" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
          <option value="">Choose a task</option>
          {others.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
        </NativeSelect>
      </div>
      <Button type="submit" size="sm" variant="secondary" disabled={taskId === ''}>Add link</Button>
    </form>
  )
}
