import * as React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { TopBar } from '@components/TopBar'
import { cn } from '@renderer/lib/utils'
import type { WorkItem } from '@components/items/ItemChip'
import { opensItem, type ToolInfo } from '@components/tools/toolInfo'
import { CIRCUIT, DRAWN_TOOLS, TASK } from './data'
import { OtherTool } from './OtherTool'
import { PacketAnalyzer } from './PacketAnalyzer'
import { useParts } from './parts'
import { SchematicEditor, type SchematicStage } from './SchematicEditor'
import { START_PIPELINE, ToolPipeline } from './ToolPipeline'
import { OTHER_TASKS, WorkBoard, type BoardTask } from './WorkBoard'

type ToolId = 'packets' | 'board' | 'schematic' | 'pipeline' | 'other'

const TABS: { id: ToolId; name: string }[] = [...DRAWN_TOOLS.map((t) => ({ id: t.id as ToolId, name: t.name })), { id: 'pipeline', name: 'Pipeline' }]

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
  const [checkingPackets, setCheckingPackets] = React.useState(false)
  const [fixing, setFixing] = React.useState(false)
  const [circuitSent, setCircuitSent] = React.useState(false)
  // A changed drawing has to be sent again
  const parts = useParts(() => setCircuitSent(false))
  const [pipeline, setPipeline] = React.useState(START_PIPELINE)
  const [other, setOther] = React.useState<{ tool: ToolInfo; item: WorkItem; from: ToolId } | null>(null)
  const mainRef = React.useRef<HTMLElement>(null)

  React.useEffect(() => {
    if (stage !== 'checking') return
    const timer = setTimeout(() => setStage('passed'), 1200)
    return () => clearTimeout(timer)
  }, [stage])

  /** The button that was just used is gone, so keyboard users continue from the top of the tool. */
  function keepFocus(): void {
    // After the menu has closed, which puts focus back on its own button
    setTimeout(() => mainRef.current?.focus(), 50)
  }

  function openTool(name: string): void {
    const found = TABS.find((t) => t.name === name)
    if (found != null) setTool(found.id)
  }

  function attach(item: WorkItem, forReview: boolean): void {
    const isFix = forReview && item.type === CIRCUIT.type
    setTask((current) => {
      const base: BoardTask = current ?? {
        id: TASK_ID, name: TASK.name, column: 'Needs you', attached: [], doneWhen: 'The node stays connected and the wiring check passes.'
      }
      return { ...base, column: isFix ? 'In review' : base.column === 'Done' ? 'Needs you' : base.column, attached: [...base.attached.filter((a) => a.id !== item.id), item] }
    })
    if (isFix) setCircuitSent(true)
    setSelectedId(TASK_ID)
  }

  function send(sent: WorkItem, target: ToolInfo): void {
    // A tool that can't open the item gets the task with the item attached
    const asTask = !opensItem(sent.type, target)
    const item = asTask ? TASK : sent
    if (target.id === 'board' || asTask) attach(sent, target.id === 'board')
    if (target.id === 'schematic' && item.id === TASK.id) {
      // Sending the task back means the circuit needs another look, so it can be changed and sent again
      setFixing(true)
      setCircuitSent(false)
      setTask((current) => (current != null ? { ...current, column: 'Running' } : current))
    }
    if (target.id === 'packets') setCheckingPackets(true)
    const drawn = TABS.find((t) => t.id === target.id)
    if (drawn == null) setOther({ tool: target, item, from: tool === 'other' ? (other?.from ?? 'packets') : tool })
    setTool(drawn?.id ?? 'other')
    keepFocus()
  }

  const evidenceSent = task?.attached.some((a) => a.type === 'evidence') ?? false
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
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-current={t.id === tool ? 'page' : undefined}
                onClick={() => setTool(t.id)}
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
        <main ref={mainRef} tabIndex={-1} className="min-h-0 flex-1 outline-none">
          {tool === 'packets' && (
            <PacketAnalyzer
              workingOn={checkingPackets ? TASK : undefined}
              onOpenWorkingOn={openTask}
              sentTo={evidenceSent ? 'Work board' : undefined}
              onSend={send}
              onOpenSentTo={openTask}
            />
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
              onPlace={() => {
                setStage('checking')
                keepFocus()
              }}
              onUndo={() => {
                setStage('missing-part')
                keepFocus()
              }}
              sentTo={circuitSent ? 'Work board' : undefined}
              onSend={send}
              onOpenSentTo={openTask}
              parts={parts}
            />
          )}
          {tool === 'pipeline' && <ToolPipeline value={pipeline} onChange={setPipeline} />}
          {tool === 'other' && other != null && (
            <OtherTool
              tool={other.tool}
              received={other.item}
              attached={task?.attached ?? []}
              onSend={send}
              onBack={() => {
                setTool(other.from)
                keepFocus()
              }}
            />
          )}
        </main>
      </div>
    </MemoryRouter>
  )
}
