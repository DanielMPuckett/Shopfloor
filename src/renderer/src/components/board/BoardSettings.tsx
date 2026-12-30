import * as React from 'react'
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Hint } from '@components/ui/Hint'
import { IconButton } from '@components/ui/IconButton'
import { Input } from '@components/ui/Input'
import { NativeSelect } from '@components/ui/NativeSelect'
import { errorReason } from '@renderer/lib/error-reason'
import { usePipelineChoice } from '@renderer/lib/use-pipeline-choice'
import { BOARD_EVENTS, FIELD_KINDS, runStage, TYPE_FIELD, type BoardField, type BoardSetup, type BoardStage, type FieldKind } from '@shared/board'
import type { Task } from '@shared/ipc-types'

const tasksText = (n: number): string => (n === 1 ? '1 task' : `${n} tasks`)
const listOf = (text: string): string[] => text.split(/[,\n]/).map((t) => t.trim()).filter(Boolean)
const hasList = (kind: FieldKind): boolean => kind === 'choice' || kind === 'labels'

const nameOf = (board: BoardSetup, id: string): string => board.stages.find((s) => s.id === id)?.name ?? ''

/** What a person changes about a board. Each change is saved at once. */
export function BoardSettings({ projectId, projectPath, board, tasks, onChanged, onClose }: {
  projectId: string
  projectPath: string
  board: BoardSetup
  tasks: readonly Task[]
  onChanged: (board: BoardSetup) => void
  onClose: () => void
}): React.JSX.Element {
  const api = window.shopfloor.board
  const { names: pipelines } = usePipelineChoice(projectId, projectPath)
  const [error, setError] = React.useState<string | null>(null)
  const [removing, setRemoving] = React.useState<{ stage: BoardStage } | { field: BoardField } | null>(null)

  async function change(call: Promise<BoardSetup>): Promise<boolean> {
    setError(null)
    try {
      onChanged(await call)
      return true
    } catch (err) {
      setError(errorReason(err, 'The board could not be changed.'))
      return false
    }
  }
  const moved = (list: ReadonlyArray<{ id: string }>, i: number, by: number): string[] => {
    const ids = list.map(({ id }) => id)
    ids.splice(i + by, 0, ...ids.splice(i, 1))
    return ids
  }

  if (removing != null) {
    const onDone = (): void => setRemoving(null)
    return 'stage' in removing
      ? <RemoveStage board={board} stage={removing.stage} tasks={tasks} error={error} onRemove={async (to) => (await change(api.removeStage(projectId, removing.stage.id, to))) && onDone()} onBack={onDone} />
      : <RemoveField field={removing.field} tasks={tasks} error={error} onRemove={async () => (await change(api.removeField(projectId, removing.field.id))) && onDone()} onBack={onDone} />
  }
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent title="Change the board" footer={<Button onClick={onClose}>Close</Button>}>
        <div className="flex flex-col gap-8">
          <section aria-labelledby="board-stages">
            <div className="flex items-center gap-1">
              <h3 id="board-stages" className="text-sm font-semibold">Stages</h3>
              <Hint label="limits">A limit is how many tasks should be in a stage at most. The board marks a stage that has more, so that people finish work before they start more.</Hint>
            </div>
            <ul className="mt-2 divide-y divide-border border-y border-border">
              {board.stages.map((stage, i) => (
                <Row key={stage.id} name={stage.name} what="stage" isFirst={i === 0} isLast={i === board.stages.length - 1}
                  onRename={(name) => change(api.changeStage(projectId, stage.id, { name }))}
                  onMove={(by) => void change(api.orderStages(projectId, moved(board.stages, i, by)))}
                  onRemove={board.stages.length > 1 ? () => { setError(null); setRemoving({ stage }) } : undefined}
                  beside={<Limit key={stage.limit} stage={stage} onSave={(limit) => change(api.changeStage(projectId, stage.id, { limit }))} />} />
              ))}
            </ul>
            <AddNamed label="New stage" onAdd={(name) => change(api.addStage(projectId, name))} />
          </section>
          <section aria-labelledby="board-moves">
            <div className="flex items-center gap-1">
              <h3 id="board-moves" className="text-sm font-semibold">Automatic moves</h3>
              <Hint label="automatic moves">Shopfloor moves a task when one of these happens. A run gets a task to {[...new Set([board.moves.merged, board.moves.passed])].map((id) => nameOf(board, id)).join(' or ')} only when everything under “Done when” is ticked and no task blocks it. Otherwise the task goes to {nameOf(board, board.moves.asks)}, and says why.</Hint>
            </div>
            <ul className="mt-2 divide-y divide-border border-y border-border">
              {BOARD_EVENTS.map(({ id, label }) => (
                <li key={id} className="flex items-center justify-between gap-3 py-2">
                  <label htmlFor={`move-${id}`} className="text-sm">{label}</label>
                  <div className="w-44 shrink-0">
                    <NativeSelect className="w-full" id={`move-${id}`} value={board.moves[id]} onChange={(e) => void change(api.setMove(projectId, id, e.target.value))}>
                      {board.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </NativeSelect>
                  </div>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="board-starts">
            <div className="flex items-center gap-1">
              <h3 id="board-starts" className="text-sm font-semibold">Start a pipeline</h3>
              <Hint label="starting a pipeline">The pipeline starts when a person puts a task in the stage. Nothing starts while another task blocks it.</Hint>
            </div>
            <ul className="mt-2 divide-y divide-border border-y border-border">
              {board.stages.filter((s) => s.start != null).map((stage) => (
                <li key={stage.id} aria-label={`${stage.name} starts ${stage.start}`} className="flex items-center justify-between gap-3 py-1 text-sm">
                  <span className="min-w-0">Moving a task to {stage.name} starts <span className="font-semibold">{stage.start}</span></span>
                  <IconButton icon={Trash2} label={`Start nothing in ${stage.name}`} onClick={() => void change(api.changeStage(projectId, stage.id, { start: null }))} />
                </li>
              ))}
              <li><AddStart stages={board.stages.filter((s) => s.start == null && s.id !== runStage(board))} pipelines={pipelines} onAdd={(stage, start) => change(api.changeStage(projectId, stage, { start }))} /></li>
            </ul>
          </section>
          <section aria-labelledby="board-fields">
            <h3 id="board-fields" className="text-sm font-semibold">Fields of a task</h3>
            <ul className="mt-2 divide-y divide-border border-y border-border">
              {board.fields.map((field, i) => (
                <Row key={field.id} name={field.name} what="field" isFirst={i === 0} isLast={i === board.fields.length - 1}
                  about={FIELD_KINDS.find((k) => k.id === field.kind)?.label}
                  onRename={(name) => change(api.changeField(projectId, field.id, { name }))}
                  onMove={(by) => void change(api.orderFields(projectId, moved(board.fields, i, by)))}
                  onRemove={field.id !== TYPE_FIELD ? () => { setError(null); setRemoving({ field }) } : undefined}
                >
                  {hasList(field.kind) && <Options key={field.options.join('\n')} field={field} tasks={tasks} onSave={(options) => change(api.changeField(projectId, field.id, { options }))} />}
                </Row>
              ))}
            </ul>
            <AddField onAdd={(field) => change(api.addField(projectId, field))} />
          </section>
          {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function AddStart({ stages, pipelines, onAdd }: { stages: readonly BoardStage[]; pipelines: readonly string[]; onAdd: (stage: string, pipeline: string) => Promise<boolean> }): React.JSX.Element {
  const [stage, setStage] = React.useState('')
  const [picked, setPicked] = React.useState('')
  const pipeline = pipelines.includes(picked) ? picked : (pipelines[0] ?? '')
  return (
    <form className="flex items-center gap-2 py-2" onSubmit={(e) => {
      e.preventDefault()
      void onAdd(stage, pipeline).then((isAdded) => isAdded && setStage(''))
    }}>
      <div className="min-w-0 flex-1">
        <NativeSelect className="w-full" aria-label="Stage that starts a pipeline" value={stage} onChange={(e) => setStage(e.target.value)}>
          <option value="">Choose a stage</option>
          {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </NativeSelect>
      </div>
      <div className="min-w-0 flex-1">
        <NativeSelect className="w-full" aria-label="Pipeline to start" value={pipeline} onChange={(e) => setPicked(e.target.value)}>
          {pipelines.map((name) => <option key={name}>{name}</option>)}
        </NativeSelect>
      </div>
      <Button type="submit" size="sm" variant="secondary" disabled={stage === ''}>Add start</Button>
    </form>
  )
}

function Row({ name, what, about, isFirst, isLast, onRename, onMove, onRemove, beside, children }: {
  name: string
  what: string
  about?: string
  isFirst: boolean
  isLast: boolean
  onRename: (name: string) => Promise<boolean>
  onMove: (by: -1 | 1) => void
  onRemove?: () => void
  beside?: React.ReactNode
  children?: React.ReactNode
}): React.JSX.Element {
  const [typed, setTyped] = React.useState(name)
  React.useEffect(() => setTyped(name), [name])
  const save = (): void => {
    if (typed.trim() === name) return setTyped(name)
    void onRename(typed).then((isSaved) => {
      if (!isSaved) setTyped(name)
    })
  }
  return (
    <li aria-label={name} className="flex flex-col gap-2 py-2">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <Input aria-label={`Name of the ${what} ${name}`} value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save() }} />
        </div>
        {beside}
        {about != null && <span className="w-32 shrink-0 pl-2 text-xs text-text-muted">{about}</span>}
        <IconButton label={`Move ${name} ${what === 'stage' ? 'left' : 'up'}`} disabled={isFirst} onClick={() => onMove(-1)} icon={ArrowUp} />
        <IconButton label={`Move ${name} ${what === 'stage' ? 'right' : 'down'}`} disabled={isLast} onClick={() => onMove(1)} icon={ArrowDown} />
        <IconButton label={`Remove ${name}`} disabled={onRemove == null} onClick={onRemove} icon={Trash2} />
      </div>
      {children}
    </li>
  )
}

/** How many tasks should be in a stage at most. */
function Limit({ stage, onSave }: { stage: BoardStage; onSave: (limit: number | null) => Promise<boolean> }): React.JSX.Element {
  const saved = stage.limit?.toString() ?? ''
  const [typed, setTyped] = React.useState(saved)
  const save = (): void => {
    if (typed.trim() === saved) return
    void onSave(typed.trim() === '' ? null : Number(typed)).then((isSaved) => {
      if (!isSaved) setTyped(saved)
    })
  }
  return (
    <div className="w-24 shrink-0">
      <Input type="number" min={1} aria-label={`Limit of ${stage.name}`} placeholder="No limit" value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save() }} />
    </div>
  )
}

/** The list of a field. It says first when tasks lose something. */
function Options({ field, tasks, onSave }: { field: BoardField; tasks: readonly Task[]; onSave: (options: string[]) => Promise<boolean> }): React.JSX.Element {
  const [typed, setTyped] = React.useState(field.options.join(', '))
  const options = listOf(typed)
  const gone = field.options.filter((o) => !options.includes(o))
  const losing = tasks.filter((task) => [task.fields?.[field.id] ?? []].flat().some((v) => gone.includes(String(v)))).length
  const isChanged = options.join('\n') !== field.options.join('\n')
  return (
    <form className="flex flex-col gap-1.5" onSubmit={(e) => {
      e.preventDefault()
      void onSave(options)
    }}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1"><Input aria-label={`List of ${field.name}, with commas`} value={typed} onChange={(e) => setTyped(e.target.value)} /></div>
        {isChanged && <Button type="submit" size="sm" variant="secondary">Save list</Button>}
      </div>
      {losing > 0 && <p role="status" className="text-xs text-warning">{tasksText(losing)} will have no {gone.join(' or ')} any more.</p>}
    </form>
  )
}

function AddNamed({ label, onAdd }: { label: string; onAdd: (name: string) => Promise<boolean> }): React.JSX.Element {
  const [name, setName] = React.useState('')
  return (
    <form className="mt-2 flex items-center gap-2" onSubmit={(e) => {
      e.preventDefault()
      void onAdd(name).then((isAdded) => isAdded && setName(''))
    }}>
      <div className="min-w-0 flex-1"><Input aria-label={label} placeholder={label} value={name} onChange={(e) => setName(e.target.value)} /></div>
      <Button type="submit" size="sm" variant="secondary" disabled={name.trim() === ''}>Add stage</Button>
    </form>
  )
}

function AddField({ onAdd }: { onAdd: (field: Omit<BoardField, 'id'>) => Promise<boolean> }): React.JSX.Element {
  const [name, setName] = React.useState('')
  const [kind, setKind] = React.useState<FieldKind>('text')
  const [options, setOptions] = React.useState('')
  const isIncomplete = name.trim() === '' || (hasList(kind) && listOf(options).length === 0)
  return (
    <form className="mt-2 flex flex-col gap-2" onSubmit={(e) => {
      e.preventDefault()
      void onAdd({ name, kind, options: hasList(kind) ? listOf(options) : [] }).then((isAdded) => {
        if (!isAdded) return
        setName('')
        setOptions('')
      })
    }}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1"><Input aria-label="New field" placeholder="New field" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <NativeSelect aria-label="What the new field holds" value={kind} onChange={(e) => setKind(e.target.value as FieldKind)}>
          {FIELD_KINDS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </NativeSelect>
        <Button type="submit" size="sm" variant="secondary" disabled={isIncomplete}>Add field</Button>
      </div>
      {hasList(kind) && <Input aria-label="List of the new field, with commas" placeholder="Low, Normal, High" value={options} onChange={(e) => setOptions(e.target.value)} />}
    </form>
  )
}

function RemoveStage({ board, stage, tasks, error, onRemove, onBack }: { board: BoardSetup; stage: BoardStage; tasks: readonly Task[]; error: string | null; onRemove: (to: string) => Promise<unknown>; onBack: () => void }): React.JSX.Element {
  const others = board.stages.filter((s) => s.id !== stage.id)
  const at = board.stages.findIndex((s) => s.id === stage.id)
  const [to, setTo] = React.useState((board.stages[at - 1] ?? others[0]).id)
  const inIt = tasks.filter((t) => t.stage === stage.id).length
  const events = BOARD_EVENTS.filter(({ id }) => board.moves[id] === stage.id)
  const id = React.useId()
  return (
    <Dialog open onOpenChange={onBack}>
      <DialogContent size="sm" title={`Remove ${stage.name}?`} footer={
        <>
          <Button variant="ghost" onClick={onBack}>Back</Button>
          <Button variant="destructive" onClick={() => void onRemove(to)}>Remove stage</Button>
        </>
      }>
        <div className="flex flex-col gap-4 text-sm">
          <p>{inIt === 0 ? 'No task is in it now.' : `${tasksText(inIt)} will move.`}</p>
          {events.length > 0 && (
            <div>
              <p>Tasks also come here when:</p>
              <ul className="mt-1 list-disc pl-5">{events.map(({ id: event, label }) => <li key={event}>{label}</li>)}</ul>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={id} className="font-medium">They go to</label>
            <NativeSelect id={id} value={to} onChange={(e) => setTo(e.target.value)}>
              {others.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </NativeSelect>
          </div>
          {error != null && <p role="alert" className="text-error">{error}</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function RemoveField({ field, tasks, error, onRemove, onBack }: { field: BoardField; tasks: readonly Task[]; error: string | null; onRemove: () => Promise<unknown>; onBack: () => void }): React.JSX.Element {
  const having = tasks.filter((t) => t.fields?.[field.id] != null).length
  return (
    <Dialog open onOpenChange={onBack}>
      <DialogContent size="sm" title={`Remove ${field.name}?`} footer={
        <>
          <Button variant="ghost" onClick={onBack}>Back</Button>
          <Button variant="destructive" onClick={() => void onRemove()}>Remove field</Button>
        </>
      }>
        <p className="text-sm">{having === 0 ? 'No task has anything in it.' : `${tasksText(having)} will lose what is in it. This can’t be undone.`}</p>
        {error != null && <p role="alert" className="mt-3 text-sm text-error">{error}</p>}
      </DialogContent>
    </Dialog>
  )
}
