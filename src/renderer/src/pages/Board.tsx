import * as React from 'react'
import { DndContext, DragOverlay, PointerSensor, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { Plus } from 'lucide-react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import type { Project, Task, TaskStage } from '@shared/ipc-types'
import { STAGES, TaskCard, type BoardTask, type TaskCardActions } from '@components/board/TaskCard'
import { TaskDialog } from '@components/board/TaskDialog'
import { AttachItemDialog } from '@components/board/AttachItemDialog'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Input } from '@components/ui/Input'
import { Select } from '@components/ui/Select'
import { toast } from '@components/ui/Toast'
import { LearnButton, LessonPanel } from '@components/tools/lessons/LessonPanel'
import type { WorkBoardState } from '@components/tools/lessons/work-board'
import { WORK_BOARD, type SentState } from '@renderer/lib/send-to'
import { errorReason } from '@renderer/lib/error-reason'
import { cn } from '@renderer/lib/utils'
import { useAppStore } from '@stores/appStore'

const REFRESH_MS = 2000

/** The tasks of these projects, read again and again so that cards move with their runs. */
function useBoardTasks(projects: Project[]): { items: BoardTask[] | null; loaded: Project[]; unreadable: Project[]; refresh: () => Promise<void> } {
  const [items, setItems] = React.useState<BoardTask[] | null>(null)
  const [loaded, setLoaded] = React.useState<Project[]>([])
  const [unreadable, setUnreadable] = React.useState<Project[]>([])
  const latest = React.useRef<symbol>()

  const refresh = React.useCallback(async (): Promise<void> => {
    const turn = (latest.current = Symbol())
    const lists = await Promise.allSettled(projects.map((p) => window.shopfloor.tasks.list(p.id)))
    // One that was asked for later has the newer answer
    if (turn !== latest.current) return
    setItems(lists.flatMap((list, i) => (list.status === 'fulfilled' ? list.value : []).map((task) => ({ task, project: projects[i] }))))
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

  return { items, loaded, unreadable, refresh }
}

interface ColumnProps extends TaskCardActions {
  stage: TaskStage
  label: string
  items: BoardTask[]
  showProject: boolean
  children?: React.ReactNode
}

function Column({ stage, label, items, showProject, children, ...actions }: ColumnProps): React.JSX.Element {
  const { setNodeRef, isOver } = useDroppable({ id: stage })
  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      className={cn('flex min-w-48 flex-1 flex-col border-l border-border first:border-l-0', isOver && 'bg-bg-raised')}
    >
      <h2 className="flex items-baseline gap-2 px-3 py-2.5 text-sm font-semibold text-text">
        {label}
        <span className="text-xs font-normal text-text-muted">{items.length}</span>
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
  const { items, loaded, unreadable, refresh } = useBoardTasks(projects)

  const [editing, setEditing] = React.useState<BoardTask | null>(null)
  // Sent from the open task: the question comes in its place
  React.useEffect(() => {
    if (sent != null) setEditing(null)
  }, [sent])
  const [deleting, setDeleting] = React.useState<BoardTask | null>(null)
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

  const actions: TaskCardActions = {
    onOpen: (item) => {
      if (item.task.started) void navigate(`/projects/${item.project.id}/tasks?taskId=${item.task.id}`)
      else setEditing(item)
    },
    onMove: (item, stage) => {
      if (stage === item.task.stage) return
      if (stage === 'running') setEditing(item)
      else void attempt(window.shopfloor.tasks.update(item.project.path, item.task.id, { stage }), 'The task could not be moved.')
    },
    onDelete: setDeleting
  }

  function onDragEnd({ active, over }: DragEndEvent): void {
    setDragged(null)
    const item = items?.find(({ task }) => task.id === active.id)
    const target = STAGES.find(({ stage }) => stage === over?.id)
    if (item != null && target != null) actions.onMove(item, target.stage)
  }

  if (id != null && projects.length === 0) return <p className="p-6 text-sm text-text-muted">This project is not in your list.</p>

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
        <h1 className="text-lg font-bold text-text">{id == null ? 'All boards' : 'Board'}</h1>
        {id != null && <LearnButton toolId={WORK_BOARD} />}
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
            <div className="flex min-h-0 min-w-0 flex-1 overflow-x-auto">
              {STAGES.map(({ stage, label }) => (
                <Column
                  key={stage}
                  stage={stage}
                  label={label}
                  items={items.filter(({ task }) => task.stage === stage).sort((a, b) => b.task.createdAt - a.task.createdAt)}
                  showProject={shown === 'all'}
                  {...actions}
                >
                  {stage === 'backlog' && shown !== 'all' && <AddTask projectId={shown} onAdded={() => void refresh()} />}
                </Column>
              ))}
            </div>
            {/* Not before the tasks are here, or the lesson would take them for new ones */}
            {loaded.some((p) => p.id === id) && <LessonPanel toolId={WORK_BOARD} state={{ tasks: items.map(({ task }) => task) } satisfies WorkBoardState} />}
          </div>
          <DragOverlay>
            {dragged != null && <p className="bg-bg-raised px-3 py-2.5 text-sm font-semibold text-text">{dragged.title}</p>}
          </DragOverlay>
        </DndContext>
      )}
      {editing != null && <TaskDialog key={editing.task.id} item={editing} onChanged={() => void refresh()} onClose={() => setEditing(null)} />}
      {sent != null && id != null && items != null && (
        <AttachItemDialog
          projectId={id}
          sent={sent}
          tasks={items.map(({ task }) => task)}
          onAttached={() => void refresh()}
          onClose={() => void navigate(`/projects/${id}/board`, { replace: true })}
        />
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
