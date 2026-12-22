import { ElectronAPI } from '@electron-toolkit/preload'
import type { Project, Task, Run, WorktreeSession, ProviderStatus, ProviderConfig, WaveStep, WaveSummary, Quest, MasteryChallenge, StoredRecommendation } from '../shared/ipc-types'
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
          input: { title: string; description: string; images?: Array<{ name: string; dataUrl: string }> }
        ) => Promise<Task>
        list: (projectId: string) => Promise<Task[]>
      }
      runs: {
        submit: (taskId: string, pipelineName?: string) => Promise<{ runId: string }>
        get: (taskId: string) => Promise<Run | null>
      }
      settings: {
        setTheme: (theme: 'light' | 'dark' | 'system') => Promise<void>
        getTheme: () => Promise<'light' | 'dark' | 'system'>
      }
      providers: {
        ping: (name: string) => Promise<boolean>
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
    }
  }
}
