import * as React from 'react'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { NativeSelect } from '@components/ui/NativeSelect'
import { StateLabel } from '@components/ui/StateLabel'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { FIELD_KINDS, runStage, type BoardSetup } from '@shared/board'
import { TABLE_TARGETS, type BoardImport, type ColumnTarget, type ImportChoices } from '@shared/board-import'

const tasksText = (n: number): string => (n === 1 ? '1 task' : `${n.toLocaleString()} tasks`)
const NEW_STAGE = ''

/** Shows what is in a file from another program, lets the person match it to the board, and adds it. */
export function ImportTasks({ projectId, board, found, onAdded, onClose }: { projectId: string; board: BoardSetup; found: BoardImport; onAdded: () => void; onClose: () => void }): React.JSX.Element {
  const [preview, setPreview] = React.useState(found)
  const [choices, setChoices] = React.useState<ImportChoices>({})
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [problems, setProblems] = React.useState<{ added: number; list: string[] } | null>(null)
  const latest = React.useRef(0)

  async function choose(more: ImportChoices): Promise<void> {
    const next = { columns: { ...choices.columns, ...more.columns }, stages: { ...choices.stages, ...more.stages } }
    setChoices(next)
    const turn = ++latest.current
    setError(null)
    try {
      const now = await window.shopfloor.board.previewImport(projectId, next)
      if (turn === latest.current) setPreview(now)
    } catch (err) {
      if (turn === latest.current) setError(errorReason(err, 'The file could not be read this way.'))
    }
  }
  async function add(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      const { added, problems: list } = await window.shopfloor.board.addImport(projectId, choices)
      onAdded()
      if (list.length > 0) return setProblems({ added, list })
      toast.success(`${tasksText(added)} added`)
      onClose()
    } catch (err) {
      setError(errorReason(err, 'The tasks could not be added.'))
      setBusy(false)
    }
  }

  if (problems != null) {
    return (
      <Dialog open onOpenChange={onClose}>
        <DialogContent title={`${tasksText(problems.added)} added`} footer={<Button onClick={onClose}>Close</Button>}>
          <p className="text-sm">This could not be brought along:</p>
          <ul className="mt-2 list-disc pl-5 text-sm [overflow-wrap:anywhere]">{problems.list.map((p) => <li key={p}>{p}</li>)}</ul>
        </DialogContent>
      </Dialog>
    )
  }

  const { file, from, columns, stages, newFields, tasks, total, known, leftOut } = preview
  const fresh = total - known
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent size="lg" title="Import tasks" description={`${tasksText(total)} in ${file}, from ${from === 'CSV' ? 'a table' : from}`} footer={
        <Button loading={busy} disabled={busy || fresh === 0 || error != null} onClick={() => void add()}>{fresh === 0 ? 'Nothing to add' : `Add ${tasksText(fresh)}`}</Button>
      }>
        <div className="flex flex-col gap-6">
          {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
          {known > 0 && <p role="status" className="text-sm">{known === 1 ? '1 of them was imported before. It stays as it is.' : `${known.toLocaleString()} of them were imported before. They stay as they are.`}</p>}
          {columns != null && (
            <Part title="Columns">
              {columns.map(({ name, example, target }) => (
                <Match key={name} name={name} about={example} value={target} onChange={(to) => void choose({ columns: { [name]: to as ColumnTarget } })}>
                  {TABLE_TARGETS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                  <optgroup label="Field of the board">{board.fields.map((f) => <option key={f.id} value={`field:${f.id}`}>{f.name}</option>)}</optgroup>
                  <optgroup label="New field">{FIELD_KINDS.map((k) => <option key={k.id} value={`new:${k.id}`}>New: {k.label.toLowerCase()}</option>)}</optgroup>
                </Match>
              ))}
            </Part>
          )}
          {stages.length > 0 && (
            <Part title="Stages">
              {stages.map(({ name, count, to }) => (
                <Match key={name} name={name} about={tasksText(count)} value={to ?? NEW_STAGE} onChange={(id) => void choose({ stages: { [name]: id === NEW_STAGE ? null : id } })}>
                  <option value={NEW_STAGE}>New stage</option>
                  {board.stages.filter((s) => s.id !== runStage(board)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Match>
              ))}
            </Part>
          )}
          {newFields.length > 0 && <p className="text-sm">The board also gets the {newFields.length === 1 ? 'field' : 'fields'} {newFields.join(', ')}.</p>}
          {leftOut.length > 0 && (
            <section aria-label="Left out">
              <h3 className="text-sm font-semibold">Left out</h3>
              <ul className="mt-1 list-disc pl-5 text-sm [overflow-wrap:anywhere]">{leftOut.map((what) => <li key={what}>{what}</li>)}</ul>
            </section>
          )}
          <Part title={tasks.length < total ? `The first ${tasks.length} tasks` : 'Tasks'}>
            {tasks.map((task, i) => (
              <li key={i} className="flex items-baseline gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold [overflow-wrap:anywhere]">{task.title}</span>
                  {task.about !== '' && <span className="block text-xs text-text-muted [overflow-wrap:anywhere]">{task.about}</span>}
                </span>
                {task.isKnown ? <StateLabel state="waiting" className="shrink-0 text-xs">Here already</StateLabel> : <span className="shrink-0 text-xs text-text-muted">{task.stage}</span>}
              </li>
            ))}
          </Part>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Part({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section aria-label={title}>
      <h3 className="text-sm font-semibold">{title}</h3>
      <ul className="mt-2 divide-y divide-border border-y border-border">{children}</ul>
    </section>
  )
}

function Match({ name, about, value, onChange, children }: { name: string; about: string; value: string; onChange: (value: string) => void; children: React.ReactNode }): React.JSX.Element {
  const id = React.useId()
  return (
    <li className="flex items-center gap-3 py-2 text-sm">
      <label htmlFor={id} className="min-w-0 flex-1">
        <span className="block font-semibold [overflow-wrap:anywhere]">{name}</span>
        {about !== '' && <span className="block truncate text-xs text-text-muted">{about}</span>}
      </label>
      <div className="w-52 shrink-0"><NativeSelect id={id} className="w-full" value={value} onChange={(e) => onChange(e.target.value)}>{children}</NativeSelect></div>
    </li>
  )
}
