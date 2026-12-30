import type Database from 'better-sqlite3'
import { ipcMain } from 'electron'
import { BOARD_METHODS, type BoardApi, type BoardSetup } from '../../shared/board'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import { addField, addStage, changeField, changeStage, getBoard, orderFields, orderStages, removeField, removeStage, setMove } from '../tasks/board-setup'
import { addSprint, changeSprint, finishSprint, placeTask, removeSprint, startSprint } from '../tasks/sprints'
import { listMoves, noteMoves } from '../tasks/task-moves'
import { linkTask, reportBug, unlinkTask } from '../tasks/task-links'
import { runsOfTask, taskOnGithub } from '../tasks/task-work'

/** What a person changes about the Board of a project. */
export function registerBoardHandlers(dbOf: (projectId: string) => Database.Database): void {
  const change = <A extends unknown[]>(apply: (db: Database.Database, ...args: A) => unknown) => async (projectId: string, ...args: A): Promise<BoardSetup> => {
    const db = dbOf(projectId)
    noteMoves(db)
    apply(db, ...args)
    noteMoves(db, () => 'You changed the board')
    return getBoard(db)
  }
  const api: BoardApi = {
    get: async (projectId) => getBoard(dbOf(projectId)),
    addStage: change(addStage),
    changeStage: change(changeStage),
    orderStages: change(orderStages),
    removeStage: change(removeStage),
    setMove: change(setMove),
    movesOf: async (projectId, taskId) => {
      noteMoves(dbOf(projectId))
      return listMoves(dbOf(projectId), taskId)
    },
    addField: change(addField),
    changeField: change(changeField),
    orderFields: change(orderFields),
    removeField: change(removeField),
    placeTask: change(placeTask),
    linkTask: change(linkTask),
    unlinkTask: change(unlinkTask),
    reportBug: change((db, taskId: string, title: string) => reportBug(db, taskId, title)),
    runsOf: async (projectId, taskId) => runsOfTask(dbOf(projectId), taskId),
    onGithub: async (projectId, taskId) => taskOnGithub(dbOf(projectId), taskId),
    addSprint: change(addSprint),
    changeSprint: change(changeSprint),
    removeSprint: change(removeSprint),
    startSprint: change(startSprint),
    finishSprint: change((db, id: string, to: string | null) => finishSprint(db, id, to))
  }
  ipcMain.handle(IPC_CHANNELS.BOARD_CALL, (_event, method: string, ...args: unknown[]) => {
    const name = BOARD_METHODS.find((m) => m === method)
    if (name == null) throw new Error(`The Board has no "${method}".`)
    return (api[name] as (...given: unknown[]) => unknown)(...args)
  })
}
