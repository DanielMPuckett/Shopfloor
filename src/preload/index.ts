import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { IPC_CHANNELS } from '../shared/ipc-types'
import type { Project, Task, TaskImage, Run, WorktreeSession, ProviderStatus, ProviderConfig, WaveStep, WaveSummary, Quest, Boss, MasteryChallenge, StoredRecommendation, GithubStatus, GithubDeviceFlowStart, GithubDeviceFlowPollResult, GithubIssueSummary, ToolingConfig, GateDecisionPayload, DimensionGrade, LatestGradeResult, ImprovementNotification, DimensionGradeHistory, UpdateCheckResult } from '../shared/ipc-types'
import type { PipelineAST } from '../shared/pipeline-types'

// Custom APIs for renderer — typed bridge
const shopfloorAPI = {
  projects: {
    register: (path: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_REGISTER, path) as Promise<Project>,
    list: () => ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_LIST) as Promise<Project[]>,
    openDialog: () =>
      ipcRenderer.invoke(IPC_CHANNELS.DIALOG_OPEN_PROJECT) as Promise<Project | null>,
    createYaml: (
      projectPath: string,
      config: { name: string; maxWorktrees: number; outputMode: 'pr' | 'branch' | 'local' }
    ) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECT_CREATE_YAML, projectPath, config) as Promise<void>
  },
  tasks: {
    create: (
      projectId: string,
      input: {
        title: string
        description: string
        images?: Array<{ name: string; dataUrl: string }>
        sourceIssueNumber?: number
        sourceIssueUrl?: string
      }
    ) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_CREATE, projectId, input) as Promise<Task>,
    list: (projectId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.TASKS_LIST, projectId) as Promise<Task[]>,
    getImages: (taskId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.TASKS_GET_IMAGES, taskId) as Promise<TaskImage[]>
  },
  runs: {
    submit: (taskId: string, pipelineName = 'default') =>
      ipcRenderer.invoke(IPC_CHANNELS.RUNS_SUBMIT, taskId, pipelineName) as Promise<{
        runId: string
      }>,
    get: (taskId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUNS_GET, taskId) as Promise<Run | null>,
    resolveGate: (payload: GateDecisionPayload) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUN_RESOLVE_GATE, payload) as Promise<boolean>,
    getMessageImage: (filePath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUN_GET_MESSAGE_IMAGE, { filePath }) as Promise<string>
  },
  settings: {
    setTheme: (theme: 'light' | 'dark' | 'system') =>
      ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_SET_THEME, theme) as Promise<void>,
    getTheme: () =>
      ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET_THEME) as Promise<'light' | 'dark' | 'system'>
  },
  providers: {
    ping: (name: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_PING, { name }) as Promise<boolean>,
    testConnection: (name: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_TEST_CONNECTION, { name }) as Promise<boolean>,
    listModels: (provider: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_LIST_MODELS, { provider }) as Promise<string[]>,
    pingAll: () =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_PING_ALL) as Promise<ProviderStatus[]>,
    saveKey: (key: string, value: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_SAVE_KEY, { key, value }) as Promise<void>,
    hasKey: (key: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_HAS_KEY, { key }) as Promise<boolean>,
    clearKey: (key: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_CLEAR_KEY, { key }) as Promise<void>,
    getConfig: (name: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_GET_CONFIG, { name }) as Promise<ProviderConfig>,
    saveConfig: (name: string, config: ProviderConfig) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_SAVE_CONFIG, { name, config }) as Promise<void>,
    onStatusChanged: (callback: (statuses: ProviderStatus[]) => void) => {
      const handler = (_event: unknown, statuses: ProviderStatus[]): void => callback(statuses)
      ipcRenderer.on(IPC_CHANNELS.PROVIDERS_STATUS_CHANGED, handler)
      return (): void => { ipcRenderer.removeListener(IPC_CHANNELS.PROVIDERS_STATUS_CHANGED, handler) }
    }
  },
  worktrees: {
    listSessions: (projectId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKTREE_LIST_SESSIONS, { projectId }) as Promise<WorktreeSession[]>,
    cleanupOrphans: (projectId: string, projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKTREE_CLEANUP_ORPHANS, { projectId, projectPath }) as Promise<void>
  },
  pipeline: {
    load: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PIPELINE_LOAD, { projectPath }) as Promise<PipelineAST>,
    update: (projectPath: string, ast: PipelineAST) =>
      ipcRenderer.invoke(IPC_CHANNELS.PIPELINE_UPDATE, { projectPath, ast }) as Promise<void>,
    resolveConflict: (projectPath: string, ast: PipelineAST) =>
      ipcRenderer.invoke(IPC_CHANNELS.PIPELINE_RESOLVE_CONFLICT, { projectPath, ast }) as Promise<void>,
    onUpdated: (callback: (ast: PipelineAST) => void) => {
      const handler = (_event: unknown, ast: PipelineAST): void => callback(ast)
      ipcRenderer.on(IPC_CHANNELS.PIPELINE_UPDATED, handler)
      return (): void => { ipcRenderer.removeListener(IPC_CHANNELS.PIPELINE_UPDATED, handler) }
    },
    onConflict: (callback: (conflict: { disk: PipelineAST; ui: PipelineAST }) => void) => {
      const handler = (_event: unknown, conflict: { disk: PipelineAST; ui: PipelineAST }): void => callback(conflict)
      ipcRenderer.on(IPC_CHANNELS.PIPELINE_CONFLICT, handler)
      return (): void => { ipcRenderer.removeListener(IPC_CHANNELS.PIPELINE_CONFLICT, handler) }
    }
  },
  waves: {
    getSteps: (runId: string, projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WAVES_GET_STEPS, { runId, projectPath }) as Promise<WaveStep[]>,
    getSummary: (runId: string, projectPath: string, projectId: string, pipelineName: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WAVES_GET_SUMMARY, { runId, projectPath, projectId, pipelineName }) as Promise<WaveSummary>
  },
  quests: {
    create: (projectPath: string, projectId: string, input: Omit<Quest, 'id' | 'createdAt' | 'completedAt' | 'status'>) =>
      ipcRenderer.invoke(IPC_CHANNELS.QUESTS_CREATE, { projectPath, projectId, input }) as Promise<Quest>,
    list: (projectPath: string, projectId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.QUESTS_LIST, { projectPath, projectId }) as Promise<Quest[]>,
    update: (projectPath: string, questId: string, fields: Partial<Pick<Quest, 'title' | 'description' | 'source' | 'criteria' | 'xpReward' | 'status'>>) =>
      ipcRenderer.invoke(IPC_CHANNELS.QUESTS_UPDATE, { projectPath, questId, fields }) as Promise<Quest>,
    delete: (projectPath: string, questId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.QUESTS_DELETE, { projectPath, questId }) as Promise<void>,
    linkRun: (projectPath: string, questId: string, runId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.QUESTS_LINK_RUN, { projectPath, questId, runId }) as Promise<void>,
    unlinkRun: (projectPath: string, questId: string, runId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.QUESTS_UNLINK_RUN, { projectPath, questId, runId }) as Promise<void>
  },
  bosses: {
    list: (projectPath: string) => ipcRenderer.invoke(IPC_CHANNELS.BOSSES_LIST, { projectPath }) as Promise<Boss[]>
  },
  mastery: {
    getChallenge: (runId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.MASTERY_GET_CHALLENGE, { runId }) as Promise<MasteryChallenge | null>,
    list: () =>
      ipcRenderer.invoke(IPC_CHANNELS.MASTERY_LIST) as Promise<MasteryChallenge[]>,
    submitSolution: (challengeId: string, userCode: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.MASTERY_SUBMIT_SOLUTION, { challengeId, userCode }) as Promise<{ passed: boolean; feedback: string }>,
    dismiss: (challengeId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.MASTERY_DISMISS, { challengeId }) as Promise<void>,
    getXp: () =>
      ipcRenderer.invoke(IPC_CHANNELS.MASTERY_GET_XP) as Promise<number>,
    onChallengeReady: (callback: (data: { challengeId: string }) => void) => {
      const handler = (_event: unknown, data: { challengeId: string }): void => callback(data)
      ipcRenderer.on(IPC_CHANNELS.MASTERY_CHALLENGE_READY, handler)
      return (): void => { ipcRenderer.removeListener(IPC_CHANNELS.MASTERY_CHALLENGE_READY, handler) }
    }
  },
  recommendations: {
    list: (projectPath: string, projectId: string, stepName?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RECOMMENDATIONS_LIST, { projectPath, projectId, stepName }) as Promise<StoredRecommendation[]>,
    dismiss: (projectPath: string, id: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RECOMMENDATIONS_DISMISS, { projectPath, id }) as Promise<void>,
    onReady: (callback: (data: { projectId: string }) => void) => {
      const handler = (_event: unknown, data: { projectId: string }): void => callback(data)
      ipcRenderer.on(IPC_CHANNELS.RECOMMENDATIONS_READY, handler)
      return (): void => { ipcRenderer.removeListener(IPC_CHANNELS.RECOMMENDATIONS_READY, handler) }
    }
  },
  grading: {
    runNow: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GRADING_RUN_NOW, { projectPath }) as Promise<DimensionGrade[]>,
    getLatest: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GRADING_GET_LATEST, { projectPath }) as Promise<LatestGradeResult | null>,
    getHistory: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GRADING_GET_HISTORY, { projectPath }) as Promise<DimensionGradeHistory[]>
  },
  improvement: {
    listNotifications: (projectPath: string, projectId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.IMPROVEMENT_LIST_NOTIFICATIONS, { projectPath, projectId }) as Promise<
        ImprovementNotification[]
      >,
    dismissNotification: (projectPath: string, id: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.IMPROVEMENT_DISMISS_NOTIFICATION, { projectPath, id }) as Promise<void>,
    onNotificationCreated: (callback: (notification: ImprovementNotification) => void) => {
      const handler = (_event: unknown, notification: ImprovementNotification): void => callback(notification)
      ipcRenderer.on(IPC_CHANNELS.IMPROVEMENT_NOTIFICATION_CREATED, handler)
      return (): void => {
        ipcRenderer.removeListener(IPC_CHANNELS.IMPROVEMENT_NOTIFICATION_CREATED, handler)
      }
    }
  },
  github: {
    status: () => ipcRenderer.invoke(IPC_CHANNELS.GITHUB_STATUS) as Promise<GithubStatus>,
    startDeviceFlow: () =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_START_DEVICE_FLOW) as Promise<GithubDeviceFlowStart>,
    pollDeviceFlow: (deviceCode: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_POLL_DEVICE_FLOW, { deviceCode }) as Promise<GithubDeviceFlowPollResult>,
    disconnect: () => ipcRenderer.invoke(IPC_CHANNELS.GITHUB_DISCONNECT) as Promise<void>,
    listIssues: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_LIST_ISSUES, { projectPath }) as Promise<GithubIssueSummary[]>
  },
  techDebt: {
    getTooling: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.TECH_DEBT_GET_TOOLING, { projectPath }) as Promise<ToolingConfig>,
    saveTooling: (projectPath: string, config: ToolingConfig) =>
      ipcRenderer.invoke(IPC_CHANNELS.TECH_DEBT_SAVE_TOOLING, { projectPath, config }) as Promise<void>
  },
  app: {
    getVersion: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_VERSION) as Promise<string>
  },
  updater: {
    check: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CHECK) as Promise<UpdateCheckResult>,
    download: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_DOWNLOAD) as Promise<void>,
    install: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_INSTALL) as Promise<void>,
    onDownloaded: (callback: () => void) => {
      const listener = (): void => callback()
      ipcRenderer.on(IPC_CHANNELS.UPDATE_DOWNLOADED, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.UPDATE_DOWNLOADED, listener)
    }
  }
}

// Use `contextBridge` APIs to expose Electron APIs to renderer
// only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('shopfloor', shopfloorAPI)
  } catch {
    // contextBridge setup error — silent in production
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.shopfloor = shopfloorAPI
}
