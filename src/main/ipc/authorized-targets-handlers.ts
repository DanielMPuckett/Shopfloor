import { ipcMain } from 'electron'
import type { AuthorizedTargetsInput } from '../../shared/authorized-targets'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import { readState, saveTargets } from '../authorized/store'

/** The screen is the only place that changes a list: no command, tool or pipeline step does. */
export function registerAuthorizedTargetsHandlers(projects: () => Array<{ id: string; path: string }>): void {
  const pathOf = (projectId: string): string => {
    const project = projects().find((p) => p.id === projectId)
    if (project == null) throw new Error('This project is not in your list.')
    return project.path
  }
  ipcMain.handle(IPC_CHANNELS.AUTHORIZED_TARGETS_GET, (_event, projectId: string) => readState(pathOf(projectId)))
  ipcMain.handle(IPC_CHANNELS.AUTHORIZED_TARGETS_SAVE, (_event, projectId: string, list: AuthorizedTargetsInput) => saveTargets(pathOf(projectId), list))
}
