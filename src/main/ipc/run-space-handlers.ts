import { BrowserWindow, ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import { parseRunSpace, type RunSpaceLimits, type RunSpaceStart, type SnapshotInfo } from '../../shared/run-space'
import { readLimits } from '../run-space/limits'
import { LiveRuns } from '../run-space/live'
import { readRecord } from '../run-space/records'
import { compareSnapshot, deleteSnapshot, restoreSnapshot, saveSnapshot } from '../run-space/snapshots'
import { sendToWindow } from '../send-to-window'
import { getAstService } from '../yaml/ast-service'

/** The screen is the only place in Shopfloor that changes the limits: no command, tool or pipeline step does. */
export function registerRunSpaceHandlers(projects: () => Array<{ id: string; path: string }>): void {
  const live = new LiveRuns((projectId, event) => BrowserWindow.getAllWindows().forEach((win) => sendToWindow(win, IPC_CHANNELS.RUN_SPACE_EVENT, projectId, event)))
  const pathOf = (projectId: string): string => {
    const project = projects().find((p) => p.id === projectId)
    if (project == null) throw new Error('This project is not in your list.')
    return project.path
  }
  const place = (projectId: string): { cwd: string; limits: RunSpaceLimits } => ({ cwd: pathOf(projectId), limits: readLimits(pathOf(projectId)) })

  ipcMain.handle(IPC_CHANNELS.RUN_SPACE_GET, (_event, projectId: string) => live.state(projectId, pathOf(projectId)))
  ipcMain.handle(IPC_CHANNELS.RUN_SPACE_SAVE_LIMITS, (_event, projectId: string, limits: unknown) => {
    getAstService(pathOf(projectId), () => undefined).setRunSpace(parseRunSpace(limits))
  })
  ipcMain.handle(IPC_CHANNELS.RUN_SPACE_START, (_event, projectId: string, start: RunSpaceStart) => {
    void live.start(projectId, pathOf(projectId), start)
  })
  ipcMain.handle(IPC_CHANNELS.RUN_SPACE_STOP, (_event, projectId: string) => live.stop(projectId))
  ipcMain.handle(IPC_CHANNELS.RUN_SPACE_SET_UP, (_event, projectId: string) => live.setUp(pathOf(projectId)))
  ipcMain.handle(IPC_CHANNELS.RUN_SPACE_RECORD, (_event, projectId: string, id: string) => readRecord(pathOf(projectId), id))
  ipcMain.handle(IPC_CHANNELS.RUN_SPACE_SNAPSHOT, async (_event, projectId: string, what: 'save' | 'compare' | 'restore' | 'delete', name: string): Promise<unknown> => {
    const where = place(projectId)
    if (what === 'save') return (await saveSnapshot(where, name)) satisfies SnapshotInfo
    if (what === 'compare') return compareSnapshot(where, name)
    if (what === 'restore') return restoreSnapshot(where, name)
    return deleteSnapshot(where.cwd, name)
  })
}
