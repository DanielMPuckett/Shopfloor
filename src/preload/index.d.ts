import { ElectronAPI } from '@electron-toolkit/preload'
import type { Project, Task, TaskImage, Run, WorktreeSession, ProviderStatus, ProviderConfig, WaveStep, WaveSummary, Quest, Boss, MasteryChallenge, StoredRecommendation, GithubStatus, GithubDeviceFlowStart, GithubDeviceFlowPollResult, GithubIssueSummary, ToolingConfig, GateDecisionPayload, DimensionGrade, LatestGradeResult, ImprovementNotification, DimensionGradeHistory, UpdateCheckResult } from '../shared/ipc-types'
import type { PipelineAST } from '../shared/pipeline-types'

declare global {
  interface Window {
    electron: ElectronAPI
    shopfloor: {
      projects: {
        register: (path: string) => Promise<Project>
        list: () => Promise<Project[]>
        openDialog: () => Promise<Project | null>
        createYaml: (
          projectPath: string,
          config: { name: string; maxWorktrees: number; outputMode: 'pr' | 'branch' | 'local' }
        ) => Promise<void>
      }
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
        ) => Promise<Task>
        list: (projectId: string) => Promise<Task[]>
        getImages: (taskId: string) => Promise<TaskImage[]>
      }
      runs: {
        submit: (taskId: string, pipelineName?: string) => Promise<{ runId: string }>
        get: (taskId: string) => Promise<Run | null>
        resolveGate: (payload: GateDecisionPayload) => Promise<boolean>
        getMessageImage: (filePath: string) => Promise<string>
      }
      settings: {
        setTheme: (theme: 'light' | 'dark' | 'system') => Promise<void>
        getTheme: () => Promise<'light' | 'dark' | 'system'>
      }
      providers: {
        ping: (name: string) => Promise<boolean>
        testConnection: (name: string) => Promise<boolean>
        listModels: (provider: string) => Promise<string[]>
        pingAll: () => Promise<ProviderStatus[]>
        saveKey: (key: string, value: string) => Promise<void>
        hasKey: (key: string) => Promise<boolean>
        clearKey: (key: string) => Promise<void>
        getConfig: (name: string) => Promise<ProviderConfig>
        saveConfig: (name: string, config: ProviderConfig) => Promise<void>
        onStatusChanged: (callback: (statuses: ProviderStatus[]) => void) => () => void
      }
      worktrees: {
        listSessions: (projectId: string) => Promise<WorktreeSession[]>
        cleanupOrphans: (projectId: string, projectPath: string) => Promise<void>
      }
      pipeline: {
        load: (projectPath: string) => Promise<PipelineAST>
        update: (projectPath: string, ast: PipelineAST) => Promise<void>
        resolveConflict: (projectPath: string, ast: PipelineAST) => Promise<void>
        onUpdated: (callback: (ast: PipelineAST) => void) => () => void
        onConflict: (callback: (conflict: { disk: PipelineAST; ui: PipelineAST }) => void) => () => void
      }
      waves: {
        getSteps: (runId: string, projectPath: string) => Promise<WaveStep[]>
        getSummary: (runId: string, projectPath: string, projectId: string, pipelineName: string) => Promise<WaveSummary>
      }
      quests: {
        create: (projectPath: string, projectId: string, input: Omit<Quest, 'id' | 'createdAt' | 'completedAt' | 'status'>) => Promise<Quest>
        list: (projectPath: string, projectId: string) => Promise<Quest[]>
        update: (projectPath: string, questId: string, fields: Partial<Pick<Quest, 'title' | 'description' | 'source' | 'criteria' | 'xpReward' | 'status'>>) => Promise<Quest>
        delete: (projectPath: string, questId: string) => Promise<void>
        linkRun: (projectPath: string, questId: string, runId: string) => Promise<void>
        unlinkRun: (projectPath: string, questId: string, runId: string) => Promise<void>
      }
      bosses: {
        list: (projectPath: string) => Promise<Boss[]>
      }
      mastery: {
        getChallenge: (runId: string) => Promise<MasteryChallenge | null>
        list: () => Promise<MasteryChallenge[]>
        submitSolution: (challengeId: string, userCode: string) => Promise<{ passed: boolean; feedback: string }>
        dismiss: (challengeId: string) => Promise<void>
        getXp: () => Promise<number>
        onChallengeReady: (callback: (data: { challengeId: string }) => void) => () => void
      }
      recommendations: {
        list: (projectPath: string, projectId: string, stepName?: string) => Promise<StoredRecommendation[]>
        dismiss: (projectPath: string, id: string) => Promise<void>
        onReady: (callback: (data: { projectId: string }) => void) => () => void
      }
      grading: {
        runNow: (projectPath: string) => Promise<DimensionGrade[]>
        getLatest: (projectPath: string) => Promise<LatestGradeResult | null>
        getHistory: (projectPath: string) => Promise<DimensionGradeHistory[]>
      }
      improvement: {
        listNotifications: (projectPath: string, projectId: string) => Promise<ImprovementNotification[]>
        dismissNotification: (projectPath: string, id: string) => Promise<void>
        onNotificationCreated: (callback: (notification: ImprovementNotification) => void) => () => void
      }
      github: {
        status: () => Promise<GithubStatus>
        startDeviceFlow: () => Promise<GithubDeviceFlowStart>
        pollDeviceFlow: (deviceCode: string) => Promise<GithubDeviceFlowPollResult>
        disconnect: () => Promise<void>
        listIssues: (projectPath: string) => Promise<GithubIssueSummary[]>
      }
      techDebt: {
        getTooling: (projectPath: string) => Promise<ToolingConfig>
        saveTooling: (projectPath: string, config: ToolingConfig) => Promise<void>
      }
      app: {
        getVersion: () => Promise<string>
      }
      updater: {
        check: () => Promise<UpdateCheckResult>
        download: () => Promise<void>
        install: () => Promise<void>
        onDownloaded: (callback: () => void) => () => void
      }
    }
  }
}
