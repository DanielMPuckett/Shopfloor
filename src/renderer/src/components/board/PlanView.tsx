import * as React from 'react'
import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { MoreHorizontal, Plus } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@components/ui/DropdownMenu'
import { Input } from '@components/ui/Input'
import { NativeSelect } from '@components/ui/NativeSelect'
import { StateLabel } from '@components/ui/StateLabel'
import { errorReason } from '@renderer/lib/error-reason'
import { cn } from '@renderer/lib/utils'
import { isDoneStage, type BoardSetup, type Sprint, type SprintPlan } from '@shared/board'
import type { Task } from '@shared/ipc-types'

type Asking = { kind: 'plan'; sprint: Sprint | null } | { kind: 'finish'; sprint: Sprint }

const day = (text: string): string => new Date(`${text}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const dates = ({ startsOn, endsOn }: SprintPlan): string =>
  startsOn != null && endsOn != null ? `${day(startsOn)} to ${day(endsOn)}` : startsOn != null ? `From ${day(startsOn)}` : endsOn != null ? `Until ${day(endsOn)}` : ''
const count = (n: number): string => (n === 1 ? '1 task' : `${n} tasks`)
const LAST = 'last:'

/** What comes next: the sprints, and the tasks that are in none, each in the order to work on them. */
export function PlanView({ projectId, board, tasks, onOpen, onChanged }: {
  projectId: string
  board: BoardSetup
  /** In their order. */
  tasks: readonly Task[]
  onOpen: (task: Task) => void
  onChanged: () => Promise<void>
}): React.JSX.Element {
  const api = window.shopfloor.board
  const [asking, setAsking] = React.useState<Asking | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [dragged, setDragged] = React.useState<Task | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  const open = [...board.sprints.filter((s) => s.state === 'active'), ...board.sprints.filter((s) => s.state === 'planned')]
  const finished = board.sprints.filter((s) => s.state === 'finished').reverse()
  const isActive = open.some((s) => s.state === 'active')
  // What is done and in no sprint needs no plan any more
  const inPlace = (sprint: string | null): Task[] =>
    tasks.filter((t) => (sprint != null ? t.sprintId === sprint : t.sprintId == null && !isDoneStage(board, t.stage)))

  async function change(call: Promise<unknown>): Promise<boolean> {
    setError(null)
    try {
      await call
      await onChanged()
      return true
    } catch (err) {
      setError(errorReason(err, 'The plan could not be changed.'))
      return false
    }
  }
  const place = (task: Task, sprint: string | null, before: string | null): void => void change(api.placeTask(projectId, task.id, { sprint, before }))

  function onDragEnd({ active, over }: DragEndEvent): void {
    setDragged(null)
    const task = tasks.find((t) => t.id === active.id)
    if (task == null || over == null || over.id === active.id) return
    const target = String(over.id)
    if (target.startsWith(LAST)) return place(task, target.slice(LAST.length) || null, null)
    const next = tasks.find((t) => t.id === target)
    if (next != null) place(task, next.sprintId ?? null, next.id)
  }

  const rows = (sprint: string | null): React.JSX.Element => {
    const list = inPlace(sprint)
    return (
      <TaskList id={`${LAST}${sprint ?? ''}`} label={sprint != null ? `Tasks of ${board.sprints.find((s) => s.id === sprint)?.name ?? ''}` : 'Tasks of the backlog'}>
        {list.map((task, i) => (
          <TaskRow key={task.id} task={task} stage={board.stages.find((s) => s.id === task.stage)?.name ?? ''} onOpen={() => onOpen(task)}>
            {i > 0 && <DropdownMenuItem onSelect={() => place(task, sprint, list[0].id)}>Move to the top</DropdownMenuItem>}
            {i > 0 && <DropdownMenuItem onSelect={() => place(task, sprint, list[i - 1].id)}>Move up</DropdownMenuItem>}
            {i < list.length - 1 && <DropdownMenuItem onSelect={() => place(task, sprint, list[i + 2]?.id ?? null)}>Move down</DropdownMenuItem>}
            {list.length > 1 && open.some((s) => s.id !== sprint) && <DropdownMenuSeparator />}
            {open.filter((s) => s.id !== sprint).map((s) => <DropdownMenuItem key={s.id} onSelect={() => place(task, s.id, null)}>Move to {s.name}</DropdownMenuItem>)}
            {sprint != null && <DropdownMenuItem onSelect={() => place(task, null, null)}>Move to the backlog</DropdownMenuItem>}
            {list.length < 2 && open.length === 0 && <DropdownMenuItem onSelect={() => onOpen(task)}>Open</DropdownMenuItem>}
          </TaskRow>
        ))}
      </TaskList>
    )
  }

  return (
    <div className="min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-4xl flex-col gap-8 px-5 py-6">
        {error != null && asking == null && <p role="alert" className="text-sm text-error">{error}</p>}
        <DndContext sensors={sensors} onDragStart={({ active }) => setDragged(tasks.find((t) => t.id === active.id) ?? null)} onDragEnd={onDragEnd} onDragCancel={() => setDragged(null)}>
          {open.map((sprint) => {
            const list = inPlace(sprint.id)
            const done = list.filter((t) => isDoneStage(board, t.stage)).length
            return (
              <section key={sprint.id} aria-label={sprint.name}>
                <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h2 className="text-base font-semibold">{sprint.name}</h2>
                  {sprint.state === 'active' && <StateLabel state="running" className="text-xs">Going on</StateLabel>}
                  <p className="mr-auto text-xs text-text-muted">{[dates(sprint), `${done} of ${count(list.length)} done`].filter(Boolean).join(' · ')}</p>
                  <Button size="sm" variant="ghost" aria-label={`Edit ${sprint.name}`} onClick={() => { setError(null); setAsking({ kind: 'plan', sprint }) }}>Edit</Button>
                  {sprint.state === 'active'
                    ? <Button size="sm" variant="secondary" onClick={() => { setError(null); setAsking({ kind: 'finish', sprint }) }}>Finish sprint</Button>
                    : !isActive && <Button size="sm" variant="secondary" onClick={() => void change(api.startSprint(projectId, sprint.id))}>Start sprint</Button>}
                </header>
                {sprint.goal !== '' && <p className="mt-1 text-sm">{sprint.goal}</p>}
                {rows(sprint.id)}
              </section>
            )
          })}
          <section aria-label="Backlog">
            <header className="flex items-center gap-3">
              <h2 className="mr-auto text-base font-semibold">Backlog</h2>
              <Button size="sm" variant="secondary" leftIcon={<Plus size={14} aria-hidden="true" />} onClick={() => { setError(null); setAsking({ kind: 'plan', sprint: null }) }}>New sprint</Button>
            </header>
            {rows(null)}
          </section>
          <DragOverlay>{dragged != null && <p className="bg-bg-raised px-3 py-2.5 text-sm font-semibold text-text">{dragged.title}</p>}</DragOverlay>
        </DndContext>
        {finished.length > 0 && (
          <section aria-label="Finished sprints">
            <h2 className="text-base font-semibold">Finished</h2>
            <ul className="mt-2 divide-y divide-border border-y border-border">
              {finished.map((sprint, i) => <li key={sprint.id}><Report sprint={sprint} isOpen={i === 0} /></li>)}
            </ul>
          </section>
        )}
      </div>
      {asking?.kind === 'plan' && (
        <PlanDialog sprint={asking.sprint} suggestion={`Sprint ${board.sprints.length + 1}`} error={error} onClose={() => { setError(null); setAsking(null) }}
          onSave={async (plan) => (await change(asking.sprint != null ? api.changeSprint(projectId, asking.sprint.id, plan) : api.addSprint(projectId, plan))) && setAsking(null)}
          onRemove={asking.sprint?.state === 'planned' ? async () => (await change(api.removeSprint(projectId, asking.sprint?.id ?? ''))) && setAsking(null) : undefined} />
      )}
      {asking?.kind === 'finish' && (
        <FinishDialog sprint={asking.sprint} unfinished={inPlace(asking.sprint.id).filter((t) => !isDoneStage(board, t.stage)).length} planned={open.filter((s) => s.state === 'planned')} error={error} onClose={() => { setError(null); setAsking(null) }}
          onFinish={async (to) => (await change(api.finishSprint(projectId, asking.sprint.id, to))) && setAsking(null)} />
      )}
    </div>
  )
}

function TaskList({ id, label, children }: { id: string; label: string; children: React.JSX.Element[] }): React.JSX.Element {
  const { setNodeRef, isOver } = useDroppable({ id })
  return (
    <div ref={setNodeRef} className={cn('mt-2 border-t border-border pb-4', isOver && 'bg-bg-raised')}>
      {children.length > 0
        ? <ul aria-label={label}>{children}</ul>
        : <p className="border-b border-border py-2.5 text-sm text-text-muted">No tasks</p>}
    </div>
  )
}

function TaskRow({ task, stage, onOpen, children }: { task: Task; stage: string; onOpen: () => void; children: React.ReactNode }): React.JSX.Element {
  const drag = useDraggable({ id: task.id })
  const drop = useDroppable({ id: task.id })
  return (
    <li
      ref={(node) => {
        drag.setNodeRef(node)
        drop.setNodeRef(node)
      }}
      aria-label={task.title}
      // The line on top shows where a dragged task goes
      className={cn('flex items-center border-b border-border', drag.isDragging && 'opacity-40', drop.isOver && !drag.isDragging && 'shadow-[0_-2px_0_var(--color-text)]')}
    >
      {/* Dragging is for the pointer only: the menu does the same from the keyboard */}
      <button type="button" {...drag.listeners} onClick={onOpen} className="flex min-w-0 flex-1 items-baseline gap-3 px-2 py-2.5 text-left hover:bg-bg-raised">
        <span className="min-w-0 flex-1 text-sm font-semibold [overflow-wrap:anywhere]">{task.title}</span>
        <span className="shrink-0 text-xs text-text-muted">{stage}</span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Actions for ${task.title}`}><MoreHorizontal size={16} /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">{children}</DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}

function Report({ sprint, isOpen }: { sprint: Sprint; isOpen: boolean }): React.JSX.Element {
  const { done = [], moved = [], to = null } = sprint.result ?? {}
  const list = (title: string, tasks: typeof done): React.JSX.Element | false => tasks.length > 0 && (
    <div>
      <h3 className="text-xs font-semibold text-text-muted">{title}</h3>
      <ul className="mt-1 text-sm">{tasks.map((t) => <li key={t.id} className="py-0.5 [overflow-wrap:anywhere]">{t.title}</li>)}</ul>
    </div>
  )
  return (
    <details open={isOpen} className="py-2.5">
      <summary className="cursor-pointer text-sm">
        <span className="font-semibold">{sprint.name}</span>
        <span className="ml-3 text-xs text-text-muted">{[dates(sprint), `${done.length} of ${count(done.length + moved.length)} done`].filter(Boolean).join(' · ')}</span>
      </summary>
      <div className="mt-2 flex flex-col gap-3 pl-4">
        {sprint.goal !== '' && <p className="text-sm">{sprint.goal}</p>}
        {list('Done', done)}
        {list(`Moved to ${to ?? 'the backlog'}`, moved)}
      </div>
    </details>
  )
}

function PlanDialog({ sprint, suggestion, error, onSave, onRemove, onClose }: { sprint: Sprint | null; suggestion: string; error: string | null; onSave: (plan: SprintPlan) => Promise<unknown>; onRemove?: () => Promise<unknown>; onClose: () => void }): React.JSX.Element {
  const [plan, setPlan] = React.useState<SprintPlan>(() => sprint ?? { name: suggestion, goal: '', startsOn: null, endsOn: null })
  const id = React.useId()
  const field = (key: keyof SprintPlan, label: string, type = 'text'): React.JSX.Element => (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <label htmlFor={`${id}${key}`} className="text-sm font-medium">{label}</label>
      <Input id={`${id}${key}`} type={type} value={plan[key] ?? ''} onChange={(e) => setPlan({ ...plan, [key]: type === 'date' && e.target.value === '' ? null : e.target.value })} />
    </div>
  )
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent size="sm" title={sprint != null ? `Edit ${sprint.name}` : 'New sprint'} footer={
        <>
          {onRemove != null && <Button variant="ghost" className="mr-auto" onClick={() => void onRemove()}>Remove sprint</Button>}
          <Button type="submit" form={id} disabled={plan.name.trim() === ''}>{sprint != null ? 'Save' : 'Add sprint'}</Button>
        </>
      }>
        <form id={id} className="flex flex-col gap-4" onSubmit={(e) => {
          e.preventDefault()
          const { name, goal, startsOn, endsOn } = plan
          void onSave({ name, goal, startsOn, endsOn })
        }}>
          {field('name', 'Name')}
          {field('goal', 'Goal')}
          <div className="flex gap-3">{field('startsOn', 'First day', 'date')}{field('endsOn', 'Last day', 'date')}</div>
          {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
        </form>
      </DialogContent>
    </Dialog>
  )
}

function FinishDialog({ sprint, unfinished, planned, error, onFinish, onClose }: { sprint: Sprint; unfinished: number; planned: Sprint[]; error: string | null; onFinish: (to: string | null) => Promise<unknown>; onClose: () => void }): React.JSX.Element {
  const [to, setTo] = React.useState(planned.length > 0 ? planned[0].id : '')
  const id = React.useId()
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent size="sm" title={`Finish ${sprint.name}?`} footer={<Button onClick={() => void onFinish(to === '' ? null : to)}>Finish sprint</Button>}>
        <div className="flex flex-col gap-4 text-sm">
          {unfinished === 0 ? <p>Every task is done.</p> : (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={id} className="font-medium">{unfinished === 1 ? '1 task isn’t done. It moves to' : `${unfinished} tasks aren’t done. They move to`}</label>
              <NativeSelect id={id} value={to} onChange={(e) => setTo(e.target.value)}>
                {planned.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                <option value="">Backlog</option>
              </NativeSelect>
            </div>
          )}
          {error != null && <p role="alert" className="text-error">{error}</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
