import * as React from 'react'
import { History } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { LearnButton, LessonPanel } from './lessons/LessonPanel'
import { ItemChip, type WorkItem } from '@components/items/ItemChip'

export interface ToolEvent {
  at: string
  text: string
}

export interface ToolFrameProps {
  /** The tool's name, as people see it everywhere. */
  name: string
  /** Set by a tool's own screen: its id, what its lesson's steps check, and what makes something to practise on. Adds Learn. */
  lesson?: { toolId: string; state: unknown; onMake?: () => Promise<void> }
  /** The item this tool is working on, when it was sent one. */
  workingOn?: WorkItem
  onOpenWorkingOn?: (item: WorkItem) => void
  /** Buttons for the tool's main actions. Keep to three. */
  actions?: React.ReactNode
  /** Newest first. */
  history?: readonly ToolEvent[]
  /** A ResultBar. */
  result?: React.ReactNode
  /** Left panel: the list of things to pick from. */
  side?: React.ReactNode
  sideLabel?: string
  /** Right panel: details of whatever is selected. */
  details?: React.ReactNode
  detailsLabel?: string
  /** The main area. */
  children: React.ReactNode
  /** Puts the dot grid behind the main area, for canvas tools. */
  canvas?: boolean
}

/**
 * The frame every tool sits in. The header, result and panels stay in the same
 * place, so someone who knows one tool can find their way around the next.
 */
export function ToolFrame({
  name,
  lesson,
  workingOn,
  onOpenWorkingOn,
  actions,
  history,
  result,
  side,
  sideLabel = 'List',
  details,
  detailsLabel = 'Details',
  children,
  canvas = false
}: ToolFrameProps): React.JSX.Element {
  return (
    <div className="flex h-full min-h-0 flex-col bg-bg text-text">
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-5 py-2">
        <h1 className="text-xl font-bold">{name}</h1>
        {workingOn != null && (
          <span className="flex min-w-0 items-center gap-2 text-xs text-text-muted">
            for <ItemChip item={workingOn} onOpen={onOpenWorkingOn} />
          </span>
        )}
        <span className="flex-1" />
        {history != null && history.length > 0 && (
          <details className="relative">
            <summary className="flex h-8 cursor-pointer list-none items-center gap-2 rounded-md px-3 text-xs font-semibold text-text-muted hover:bg-accent-subtle hover:text-text">
              <History size={14} aria-hidden="true" /> History
            </summary>
            <ol className="absolute right-0 top-full z-40 mt-1 w-80 rounded-md border border-border bg-bg p-3 shadow-md">
              {history.map((event, i) => (
                <li key={i} className="flex gap-3 py-1 text-xs">
                  <span className="shrink-0 tabular-nums text-text-muted">{event.at}</span>
                  {event.text}
                </li>
              ))}
            </ol>
          </details>
        )}
        {lesson != null && <LearnButton toolId={lesson.toolId} />}
        {actions}
      </header>
      {result}
      <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-auto">
        {side != null && (
          <aside aria-label={sideLabel} className="w-60 shrink-0 overflow-auto border-r border-border bg-bg-subtle max-lg:max-h-64 max-lg:w-full max-lg:border-b max-lg:border-r-0">
            {side}
          </aside>
        )}
        <section aria-label={name} className={cn('min-w-0 flex-1 overflow-auto max-lg:h-96 max-lg:flex-none', canvas && 'floor-grid')}>
          {children}
        </section>
        {/* One column for both, so that the tool keeps its room beside a lesson */}
        <div className="flex min-h-0 shrink-0 flex-col max-lg:contents">
          {lesson != null && <LessonPanel toolId={lesson.toolId} state={lesson.state} onMake={lesson.onMake} className={details != null ? 'lg:max-h-3/5 lg:border-b' : 'lg:flex-1'} />}
          {details != null && (
            <aside aria-label={detailsLabel} className="min-h-0 w-80 flex-1 overflow-auto border-l border-border bg-bg-subtle max-lg:w-full max-lg:flex-none max-lg:border-l-0 max-lg:border-t">
              {details}
            </aside>
          )}
        </div>
      </div>
    </div>
  )
}
