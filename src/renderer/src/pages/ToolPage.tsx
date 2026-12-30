import * as React from 'react'
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom'
import type { OpenedItem } from '@shared/ipc-types'
import { findTool } from '@shared/tools'
import { TOOL_SCREENS } from '@components/tools/screens'
import { WORK_BOARD, type SentState } from '@renderer/lib/send-to'
import { useAppStore } from '@stores/appStore'

type Opening = { state: 'loading' } | { state: 'gone' } | { state: 'open'; opened: OpenedItem | null }

/** A tool's screen, with the item that was sent to it. */
export function ToolPage({ screens = TOOL_SCREENS }: { screens?: typeof TOOL_SCREENS }): React.JSX.Element {
  const { id = '', toolId = '' } = useParams<{ id: string; toolId: string }>()
  const project = useAppStore((s) => s.projects).find((p) => p.id === id)
  const [params] = useSearchParams()
  const [taskId, itemId] = [params.get('task'), params.get('item')]
  const sent = (useLocation().state as SentState | null)?.sent
  const [opening, setOpening] = React.useState<Opening>({ state: 'loading' })

  React.useEffect(() => {
    let left = false
    const set = (opened: OpenedItem | null, asked: boolean): void => {
      if (!left) setOpening(asked && opened == null ? { state: 'gone' } : { state: 'open', opened })
    }
    setOpening({ state: 'loading' })
    if (taskId != null) {
      window.shopfloor.tasks.getItem(id, taskId, itemId ?? undefined).then(
        (opened) => set(opened, true),
        () => set(null, true)
      )
    } else set(sent != null && 'item' in sent ? { name: sent.name, item: sent.item, from: sent.from } : null, false)
    return () => {
      left = true
    }
  }, [id, toolId, taskId, itemId, sent])

  if (toolId === WORK_BOARD) return <Navigate to={`/projects/${id}/board`} replace />
  const Screen = Object.hasOwn(screens, toolId) ? screens[toolId] : undefined
  if (project == null) return <p className="p-6 text-sm text-text-muted">This project is not in your list.</p>
  if (Screen == null) return <p className="p-6 text-sm text-text-muted">{findTool(toolId)?.name ?? 'This tool'} has no screen yet.</p>
  if (opening.state === 'loading') return <p className="p-6 text-sm text-text-muted">Opening…</p>
  if (opening.state === 'gone') return <p role="alert" className="p-6 text-sm text-error">What was sent here is no longer attached to its task.</p>
  // A new item starts the tool again, so that nothing of the last one is left in it
  return <Screen key={`${toolId} ${taskId ?? ''} ${itemId ?? ''}`} project={project} opened={opening.opened} />
}
