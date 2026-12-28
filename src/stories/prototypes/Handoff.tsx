import * as React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { TopBar } from '@components/TopBar'
import { cn } from '@renderer/lib/utils'
import type { WorkItem } from '@components/items/ItemChip'
import type { ToolInfo } from '@components/tools/toolInfo'
import { CIRCUIT, TASK, TOOLS } from './data'
import { PacketAnalyzer } from './PacketAnalyzer'
import { SchematicEditor, type SchematicStage } from './SchematicEditor'
import { OTHER_TASKS, WorkBoard, type BoardTask } from './WorkBoard'

type ToolId = 'packets' | 'board' | 'schematic'

const TASK_ID = '214'

/**
 * Three tools, one piece of work. A problem found in the Packet analyzer becomes
 * a task on the Work board, is fixed in the Schematic editor, and comes back to
 * the same task for review.
 */
export function Handoff({ startAt = 'packets' }: { startAt?: ToolId }): React.JSX.Element {
  const [tool, setTool] = React.useState<ToolId>(startAt)
  const [task, setTask] = React.useState<BoardTask | null>(null)
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [stage, setStage] = React.useState<SchematicStage>('missing-part')
  const [fixing, setFixing] = React.useState(false)

  React.useEffect(() => {
    if (stage !== 'checking') return
    const timer = setTimeout(() => setStage('passed'), 1200)
    return () => clearTimeout(timer)
  }, [stage])

  function openTool(name: string): void {
    const found = TOOLS.find((t) => t.name === name)
    if (found != null) setTool(found.id as ToolId)
  }

  function send(item: WorkItem, target: ToolInfo): void {
    if (target.id === 'board') {
      setTask((current) =>
        current == null
          ? { id: TASK_ID, name: TASK.name, column: 'Needs you', attached: [item], doneWhen: 'The node stays connected and the wiring check passes.' }
          : { ...current, column: item.type === CIRCUIT.type ? 'In review' : current.column, attached: [...current.attached.filter((a) => a.id !== item.id), item] }
      )
      setSelectedId(TASK_ID)
    }
    if (target.id === 'schematic' && item.id === TASK.id) {
      setFixing(true)
      setTask((current) => (current != null ? { ...current, column: 'Running' } : current))
    }
    setTool(target.id as ToolId)
  }

  const attached = (type: string): boolean => task?.attached.some((a) => a.type === type) ?? false
  const tasks = task != null ? [task, ...OTHER_TASKS] : OTHER_TASKS

  function openTask(): void {
    setSelectedId(TASK_ID)
    setTool('board')
  }

  return (
    <MemoryRouter>
      <div className="flex h-dvh flex-col bg-bg">
        <TopBar persistedTheme="dark" onThemeToggle={() => {}} onAddProject={() => {}} onSettingsClick={() => {}}>
          <nav aria-label="Tools" className="flex items-stretch overflow-x-auto">
            <span aria-hidden="true" className="self-center px-2 text-xl text-waiting">/</span>
            {TOOLS.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-current={t.id === tool ? 'page' : undefined}
                onClick={() => setTool(t.id as ToolId)}
                className={cn(
                  'shrink-0 border-b-[3px] border-transparent px-2.5 pt-[3px] text-sm font-semibold text-text-muted -outline-offset-2 hover:text-text',
                  t.id === tool && 'border-text text-text'
                )}
              >
                {t.name}
              </button>
            ))}
          </nav>
        </TopBar>
        <main className="min-h-0 flex-1">
          {tool === 'packets' && (
            <PacketAnalyzer sentTo={attached('evidence') ? 'Work board' : undefined} onSend={send} onOpenSentTo={openTask} />
          )}
          {tool === 'board' && (
            <WorkBoard
              tasks={tasks}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onSend={send}
              onOpenTool={openTool}
              onApprove={() => setTask((current) => (current != null ? { ...current, column: 'Done' } : current))}
            />
          )}
          {tool === 'schematic' && (
            <SchematicEditor
              workingOn={fixing ? TASK : undefined}
              onOpenWorkingOn={openTask}
              stage={stage}
              onPlace={() => setStage('checking')}
              onUndo={() => setStage('missing-part')}
              sentTo={attached('circuit') ? 'Work board' : undefined}
              onSend={send}
              onOpenSentTo={openTask}
            />
          )}
        </main>
      </div>
    </MemoryRouter>
  )
}
