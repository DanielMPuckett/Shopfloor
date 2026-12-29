import type { ItemToAttach } from '@shared/ipc-types'
import { opensItem } from '@components/tools/toolInfo'
import type { ToolInfo } from '@shared/tools'

/** An item that a person sends: attached to a task, or straight from a tool. */
export type SentItem = { name: string; type: string } & ItemToAttach

/** What travels with the address to the receiving screen. It survives a reload, but isn't shared with a link. */
export interface SentState {
  sent?: SentItem
}

/** The Board is the Work board's screen. It asks which task an item is for. */
export const WORK_BOARD = 'work-board-and-backlog'

export const toolScreen = (projectId: string, toolId: string): string =>
  toolId === WORK_BOARD ? `/projects/${projectId}/board` : `/projects/${projectId}/tools/${toolId}`

export interface Destination {
  to: string
  state?: SentState
}

/**
 * Where Send to takes an item. A tool that opens its type gets the item, any
 * other gets a task with the item attached. Only the screen opens: running one
 * of the tool's actions still asks for everything it asks for there.
 */
export async function sendTo(projectId: string, sent: SentItem, tool: ToolInfo): Promise<Destination> {
  const screen = toolScreen(projectId, tool.id)
  if (tool.id === WORK_BOARD) return { to: screen, state: { sent } }
  if (opensItem(sent.type, tool)) {
    if ('itemId' in sent) return { to: `${screen}?${new URLSearchParams({ task: sent.taskId, item: sent.itemId }).toString()}` }
    return { to: screen, state: { sent } }
  }
  const taskId = 'itemId' in sent ? sent.taskId : (await window.shopfloor.tasks.attachItem({ projectId, what: sent })).taskId
  return { to: `${screen}?${new URLSearchParams({ task: taskId }).toString()}` }
}
