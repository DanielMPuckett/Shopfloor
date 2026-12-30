import * as React from 'react'
import { DndContext, DragOverlay, PointerSensor, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { Import, Plus, Settings2 } from 'lucide-react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { isDoneStage, runStage, type BoardSetup } from '@shared/board'
import type { BoardImport } from '@shared/board-import'
import type { Project, Task } from '@shared/ipc-types'
import { BoardSettings } from '@components/board/BoardSettings'
import { ImportTasks } from '@components/board/ImportTasks'
import { PlanView } from '@components/board/PlanView'
import { TaskCard, type BoardTask, type TaskCardActions } from '@components/board/TaskCard'
import { TaskDialog } from '@components/board/TaskDialog'
import { AttachItemDialog } from '@components/board/AttachItemDialog'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Input } from '@components/ui/Input'
import { NativeSelect } from '@components/ui/NativeSelect'
import { Select } from '@components/ui/Select'
import { StateLabel } from '@components/ui/StateLabel'
import { toast } from '@components/ui/Toast'
import { LearnButton, LessonPanel } from '@components/tools/lessons/LessonPanel'
import { addPracticePipeline, type WorkBoardState } from '@components/tools/lessons/work-board'
import { WORK_BOARD, type SentState } from '@renderer/lib/send-to'
import { errorReason } from '@renderer/lib/error-reason'
import { cn } from '@renderer/lib/utils'
import { useAppStore } from '@stores/appStore'

const REFRESH_MS = 2000

const blockersOf = (task: Task, tasks: readonly Task[], board: BoardSetup): string[] =>
  isDoneStage(board, task.stage) ? [] : (task.links ?? []).flatMap(({ kind, taskId }) => {
    const other = kind === 'blocked-by' ? tasks.find((t) => t.id === taskId) : undefined
    return other != null && !isDoneStage(board, other.stage) ? [other.title] : []
  })

/** The tasks of these projects, read again and again so that cards move with their runs. */
function useBoardTasks(projects: Project[]): { items: BoardTask[] | null; boards: ReadonlyMap<string, BoardSetup>; loaded: Project[]; unreadable: Project[]; refresh: () => Promise<void> } {
  const [items, setItems] = React.useState<BoardTask[] | null>(null)
  const [boards, setBoards] = React.useState<ReadonlyMap<string, BoardSetup>>(new Map())
  const [loaded, setLoaded] = React.useState<Project[]>([])
  const [unreadable, setUnreadable] = React.useState<Project[]>([])
  const latest = React.useRef<symbol>()

  const refresh = React.useCallback(async (): Promise<void> => {
    const turn = (latest.current = Symbol())
    const lists = await Promise.allSettled(projects.map(async (p) => ({ tasks: await window.shopfloor.tasks.list(p.id), board: await window.shopfloor.board.get(p.id) })))
    // One that was asked for later has the newer answer
    if (turn !== latest.current) return
    setItems(lists.flatMap((list, i) => (list.status === 'fulfilled' ? list.value.tasks.map((task) => ({ task, project: projects[i], board: list.value.board, waitsFor: blockersOf(task, list.value.tasks, list.value.board) })) : [])))
    setBoards(new Map(lists.flatMap((list, i) => (list.status === 'fulfilled' ? [[projects[i].id, list.value.board] as const] : []))))
    setLoaded(projects)
    setUnreadable(projects.filter((_, i) => lists[i].status === 'rejected'))
  }, [projects])

  React.useEffect(() => {
    void refresh()
    const timer = setInterval(() => void refresh(), REFRESH_MS)
    return () => {
      latest.current = undefined
      clearInterval(timer)
    }
  }, [refresh])

  return { items, boards, loaded, unreadable, refresh }
}

interface ColumnOfBoard {
  /** The name in small letters: with several projects, their stages of the same name share a column. */
  key: string
  label: string
  /** The stage's id in each project that has it. */
  stages: ReadonlyMap<string, string>
}

function columnsOf(boards: ReadonlyMap<string, BoardSetup>): ColumnOfBoard[] {
  const columns: Array<ColumnOfBoard & { stages: Map<string, string> }> = []
  for (const [projectId, { stages }] of boards) {
    let at = 0
    for (const { id, name } of stages) {
      const key = name.toLowerCase()
      const known = columns.findIndex((c) => c.key === key)
      if (known < 0) columns.splice(at, 0, { key, label: name, stages: new Map([[projectId, id]]) })
      else columns[known].stages.set(projectId, id)
      // One that only this project has comes after the one before it
      at = (known < 0 ? at : known) + 1
    }
  }
  return columns
}

interface ColumnProps extends TaskCardActions {
  id: string
  label: string
  /** How many should be in it at most. */
  limit: number | null
  items: BoardTask[]
  /** How many are in it. More than `items` when only one sprint is shown. */
  inStage: number
  showProject: boolean
  children?: React.ReactNode
}

function Column({ id, label, limit, items, inStage, showProject, children, ...actions }: ColumnProps): React.JSX.Element {
  const { setNodeRef, isOver } = useDroppable({ id })
  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      className={cn('flex min-w-48 flex-1 flex-col border-l border-border first:border-l-0', isOver && 'bg-bg-raised')}
    >
      <h2 className="flex items-baseline gap-2 px-3 py-2.5 text-sm font-semibold text-text">
        {label}
        {limit != null && inStage > limit
          ? <StateLabel state="needs-you" className="text-xs">{inStage} of {limit}, over the limit</StateLabel>
          : <span className="text-xs font-normal text-text-muted">{limit != null ? `${inStage} of ${limit}` : items.length}</span>}
      </h2>
      {children}
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {items.map((item) => (
          <TaskCard key={item.task.id} item={item} showProject={showProject} {...actions} />
        ))}
      </ul>
    </section>
  )
}

function AddTask({ projectId, onAdded }: { projectId: string; onAdded: () => void }): React.JSX.Element {
  const [title, setTitle] = React.useState('')
  const [adding, setAdding] = React.useState(false)

  async function add(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    if (title.trim() === '' || adding) return
    setAdding(true)
    try {
      await window.shopfloor.tasks.create(projectId, { title: title.trim(), description: '' })
      setTitle('')
      onAdded()
    } catch (err) {
      toast.error(errorReason(err, 'The task could not be added.'))
    }
    setAdding(false)
  }

  return (
    <form onSubmit={(e) => void add(e)} className="flex items-center gap-1 border-b border-border px-3 pb-2.5">
      <div className="min-w-0 flex-1">
        <Input aria-label="New task" placeholder="New task" value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <Button type="submit" size="icon" variant="ghost" aria-label="Add task" disabled={adding || title.trim() === ''}>
        <Plus size={16} />
      </Button>
    </form>
  )
}

/** One project's board, or with no project in the address, the tasks of all of them. */
export function Board(): React.JSX.Element {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  /** What Send to brought here, until it is attached or left. */
  const sent = (useLocation().state as SentState | null)?.sent
  const all = useAppStore((s) => s.projects)
  const [picked, setPicked] = React.useState('all')

  const shown = id ?? picked
  const projects = React.useMemo(() => (shown === 'all' ? all : all.filter((p) => p.id === shown)), [all, shown])
  const { items, boards, loaded, unreadable, refresh } = useBoardTasks(projects)
  const columns = React.useMemo(() => columnsOf(boards), [boards])
  const [isChanging, setIsChanging] = React.useState(false)
  const [hasPractice, setHasPractice] = React.useState(false)
  const [importing, setImporting] = React.useState<BoardImport | null>(null)
  /** The board of the one project that is shown. */
  const board = boards.get(shown)

  const [view, setView] = React.useState<'board' | 'plan'>('board')
  const sprint = board?.sprints.find((s) => s.state === 'active')
  const [isSprintOnly, setIsSprintOnly] = React.useState(false)
  const onlySprint = isSprintOnly ? sprint?.id : undefined
  const inOrder = React.useMemo(() => items?.toSorted((a, b) => (a.task.position ?? 0) - (b.task.position ?? 0)) ?? [], [items])

  const [editing, setEditing] = React.useState<BoardTask | null>(null)
  // Sent from the open task: the question comes in its place
  React.useEffect(() => {
    if (sent != null) setEditing(null)
  }, [sent])
  const [deleting, setDeleting] = React.useState<BoardTask | null>(null)
  /** Asked to go to Done, though something is still open. */
  const [finishing, setFinishing] = React.useState<{ item: BoardTask; stage: string } | null>(null)
  const [dragged, setDragged] = React.useState<Task | null>(null)
  // A click opens the task, so a drag only starts after some distance.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  async function attempt(call: Promise<unknown>, failed: string): Promise<void> {
    try {
      await call
    } catch (err) {
      toast.error(errorReason(err, failed))
    }
    await refresh()
  }

  async function openImport(): Promise<void> {
    try {
      setImporting(await window.shopfloor.board.readImport(shown))
    } catch (err) {
      toast.error(errorReason(err, 'The file could not be read.'))
    }
  }

  const actions: TaskCardActions = {
    onOpen: (item) => {
      if (item.task.started) void navigate(`/projects/${item.project.id}/tasks?taskId=${item.task.id}`)
      else setEditing(item)
    },
    onDetails: setEditing,
    onStart: setEditing,
    onMove: (item, stage) => {
      if (stage === item.task.stage) return
      if (stage === runStage(item.board)) setEditing(item)
      else if (isDoneStage(item.board, stage) && item.task.openChecks != null) setFinishing({ item, stage })
      else void attempt(window.shopfloor.tasks.update(item.project.path, item.task.id, { stage }), 'The task could not be moved.')
    },
    onDelete: setDeleting
  }

  function onDragEnd({ active, over }: DragEndEvent): void {
    setDragged(null)
    const item = items?.find(({ task }) => task.id === active.id)
    const target = columns.find(({ key }) => key === over?.id)
    if (item == null || target == null) return
    const stage = target.stages.get(item.project.id)
    if (stage != null) actions.onMove(item, stage)
    else toast.error(`${item.project.name} has no stage called ${target.label}`)
  }

  if (id != null && projects.length === 0) return <p className="p-6 text-sm text-text-muted">This project is not in your list.</p>

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-border px-5 py-3">
        <h1 className="mr-auto text-lg font-bold text-text">{id == null ? 'All boards' : 'Board'}</h1>
        {board != null && view === 'board' && sprint != null && (
          <NativeSelect aria-label="Which tasks" value={onlySprint ?? ''} onChange={(e) => setIsSprintOnly(e.target.value !== '')}>
            <option value="">All tasks</option>
            <option value={sprint.id}>{sprint.name}</option>
          </NativeSelect>
        )}
        {id != null && (
          <div role="group" aria-label="View" className="flex gap-1">
            {(['board', 'plan'] as const).map((v) => <Button key={v} size="sm" variant={view === v ? 'secondary' : 'ghost'} aria-pressed={view === v} onClick={() => setView(v)}>{v === 'board' ? 'Stages' : 'Plan'}</Button>)}
          </div>
        )}
        {id != null && <LearnButton toolId={WORK_BOARD} />}
        {id != null && board != null && <Button size="sm" variant="ghost" leftIcon={<Import size={14} aria-hidden="true" />} onClick={() => void openImport()}>Import</Button>}
        {id != null && board != null && <Button size="sm" variant="secondary" leftIcon={<Settings2 size={14} aria-hidden="true" />} onClick={() => setIsChanging(true)}>Change board</Button>}
        {id == null && (
          <Select
            ariaLabel="Project"
            className="w-56"
            value={picked}
            onValueChange={setPicked}
            options={[{ value: 'all', label: 'All projects' }, ...all.map((p) => ({ value: p.id, label: p.name }))]}
          />
        )}
      </header>
      {unreadable.length > 0 && (
        <p role="alert" className="border-b border-border px-5 py-2 text-sm text-error">
          Could not read the tasks of {unreadable.map((p) => p.name).join(', ')}.
        </p>
      )}
      {items != null && (
        <DndContext
          sensors={sensors}
          onDragStart={({ active }) => setDragged(items.find(({ task }) => task.id === active.id)?.task ?? null)}
          onDragEnd={onDragEnd}
          onDragCancel={() => setDragged(null)}
        >
          <div className="flex min-h-0 flex-1 max-lg:flex-col">
            {view === 'plan' && id != null && board != null ? (
              <PlanView projectId={id} board={board} tasks={inOrder.map(({ task }) => task)} onChanged={refresh} onOpen={(task) => {
                const item = items.find((i) => i.task.id === task.id)
                if (item != null) actions.onDetails(item)
              }} />
            ) : <div className="flex min-h-0 min-w-0 flex-1 overflow-x-auto">
              {columns.map(({ key, label, stages }) => (
                <Column
                  key={key}
                  id={key}
                  label={label}
                  limit={board?.stages.find((s) => s.id === stages.get(shown))?.limit ?? null}
                  inStage={inOrder.filter(({ task, project }) => stages.get(project.id) === task.stage).length}
                  items={inOrder.filter(({ task, project }) => stages.get(project.id) === task.stage && (onlySprint == null || task.sprintId === onlySprint))}
                  showProject={shown === 'all'}
                  {...actions}
                >
                  {board != null && onlySprint == null && stages.get(shown) === board.moves.new && <AddTask projectId={shown} onAdded={() => void refresh()} />}
                </Column>
              ))}
            </div>}
            {/* Not before the tasks are here, or the lesson would take them for new ones */}
            {loaded.some((p) => p.id === id) && <LessonPanel toolId={WORK_BOARD} state={{ tasks: items.map(({ task }) => task), hasPractice } satisfies WorkBoardState} onMake={async () => {
              await addPracticePipeline(projects[0].path)
              setHasPractice(true)
            }} />}
          </div>
          <DragOverlay>
            {dragged != null && <p className="bg-bg-raised px-3 py-2.5 text-sm font-semibold text-text">{dragged.title}</p>}
          </DragOverlay>
        </DndContext>
      )}
      {importing != null && board != null && <ImportTasks projectId={shown} board={board} found={importing} onAdded={() => void refresh()} onClose={() => setImporting(null)} />}
      {isChanging && board != null && items != null && <BoardSettings projectId={shown} projectPath={projects[0].path} board={board} tasks={items.map(({ task }) => task)} onChanged={() => void refresh()} onClose={() => setIsChanging(false)} />}
      {editing != null && <TaskDialog key={editing.task.id} item={items?.find(({ task }) => task.id === editing.task.id) ?? editing}
        tasks={(items ?? []).flatMap(({ task, project }) => (project.id === editing.project.id ? [task] : []))}
        onOpenRun={() => void navigate(`/projects/${editing.project.id}/tasks?taskId=${editing.task.id}`)}
        onOpenTask={(task) => setEditing(items?.find((i) => i.task.id === task.id) ?? null)}
        onChanged={() => void refresh()} onClose={() => setEditing(null)} />}
      {sent != null && id != null && items != null && (
        <AttachItemDialog
          projectId={id}
          sent={sent}
          tasks={items.map(({ task }) => task)}
          onAttached={() => void refresh()}
          onClose={() => void navigate(`/projects/${id}/board`, { replace: true })}
        />
      )}
      {finishing != null && (
        <Dialog open onOpenChange={() => setFinishing(null)}>
          <DialogContent
            size="sm"
            title={`Is “${finishing.item.task.title}” done?`}
            footer={
              <Button
                onClick={() => {
                  const { item: { task, project }, stage } = finishing
                  setFinishing(null)
                  void attempt(window.shopfloor.tasks.update(project.path, task.id, { stage, anyway: true }), 'The task could not be moved.')
                }}
              >
                Move it anyway
              </Button>
            }
          >
            <ul className="list-disc pl-5 text-sm">{finishing.item.task.openChecks?.map((check) => <li key={check} className="first-letter:uppercase">{check}</li>)}</ul>
          </DialogContent>
        </Dialog>
      )}
      {deleting != null && (
        <Dialog open onOpenChange={() => setDeleting(null)}>
          <DialogContent
            size="sm"
            title="Delete this task?"
            footer={
              <Button
                variant="destructive"
                onClick={() => {
                  setDeleting(null)
                  void attempt(window.shopfloor.tasks.delete(deleting.project.path, deleting.task.id), 'The task could not be deleted.')
                }}
              >
                Delete task
              </Button>
            }
          >
            <p className="text-sm text-text">{deleting.task.title}</p>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
