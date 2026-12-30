import { BOARD_METHODS, type BoardApi } from '@shared/board'
import { plainBoard } from '@shared/testing/board'
import type { Meta, StoryObj } from '@storybook/react-vite'
import React from 'react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { useAppStore } from '@stores/appStore'
import { ProjectTasks } from '@pages/ProjectTasks'
import { IPC_CHANNELS } from '@shared/ipc-types'
import type { Project, Task, Run, AgentMessage } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// Sample data
// ---------------------------------------------------------------------------

const now = Date.now()

const sampleProject: Project = {
  id: 'proj-1',
  name: 'Alpha Service',
  path: '/home/user/alpha-service',
  createdAt: now,
  updatedAt: now
}

const pendingTask: Task = {
  id: 'task-1',
  projectId: 'proj-1',
  title: 'Add dark mode toggle',
  description: 'Implement a theme switcher that persists user preference across sessions.',
  status: 'waiting',
  stage: 'backlog',
  started: false,
  noChanges: false,
  createdAt: now - 60000,
  updatedAt: now - 60000,
  sourceIssueNumber: null,
  sourceIssueUrl: null
}

const runningTask: Task = {
  id: 'task-2',
  projectId: 'proj-1',
  title: 'Fix login redirect bug',
  description: 'After login, users are redirected to /undefined instead of the dashboard.',
  status: 'running',
  stage: 'running',
  started: true,
  noChanges: false,
  createdAt: now - 30000,
  updatedAt: now - 10000,
  sourceIssueNumber: null,
  sourceIssueUrl: null
}

const successTask: Task = {
  id: 'task-3',
  projectId: 'proj-1',
  title: 'Update README with setup instructions',
  description: 'Add local dev setup, environment variables list, and testing instructions.',
  status: 'done',
  stage: 'done',
  started: true,
  noChanges: false,
  createdAt: now - 120000,
  updatedAt: now - 90000,
  sourceIssueNumber: null,
  sourceIssueUrl: null
}

const failedTask: Task = {
  id: 'task-4',
  projectId: 'proj-1',
  title: 'Migrate database schema',
  description: 'Run Prisma migration for the new user preferences table.',
  status: 'failed',
  stage: 'needs-you',
  started: true,
  noChanges: false,
  createdAt: now - 180000,
  updatedAt: now - 170000,
  sourceIssueNumber: null,
  sourceIssueUrl: null
}

const activeRun: Run = {
  id: 'run-2',
  taskId: 'task-2',
  status: 'running',
  branchName: 'fix/login-redirect',
  branchUrl: null,
  startedAt: now - 10000,
  completedAt: null,
  noChanges: false, pipelineName: 'default', startedBy: null,
  stopped: false,
  error: null
}

const successRun: Run = {
  id: 'run-3',
  taskId: 'task-3',
  status: 'success',
  branchName: 'docs/readme-setup',
  branchUrl: 'https://github.com/example/repo/pull/42',
  startedAt: now - 90000,
  completedAt: now - 80000,
  noChanges: false, pipelineName: 'default', startedBy: null,
  stopped: false,
  error: null
}

const failedRun: Run = {
  id: 'run-4',
  taskId: 'task-4',
  status: 'failed',
  branchName: null,
  branchUrl: null,
  startedAt: now - 170000,
  completedAt: now - 160000,
  noChanges: false, pipelineName: 'default', startedBy: null,
  stopped: false,
  error: 'Migration failed: relation "user_preferences" already exists'
}

// ---------------------------------------------------------------------------
// Store initialiser
// ---------------------------------------------------------------------------

interface StoreInitProps {
  projects: Project[]
  children: React.ReactNode
}

function StoreInit({ projects, children }: StoreInitProps): React.JSX.Element {
  const setProjects = useAppStore((s) => s.setProjects)

  React.useEffect(() => {
    setProjects(projects)
  }, [projects, setProjects])

  return <>{children}</>
}

// ---------------------------------------------------------------------------
// window.shopfloor mock helper
// ---------------------------------------------------------------------------

interface ShopfloorOverrides {
  tasksList?: () => Promise<Task[]>
  tasksCreate?: (projectId: string, input: { title: string; description: string }) => Promise<Task>
  runsGet?: (taskId: string) => Promise<Run | null>
  runsSubmit?: (taskId: string) => Promise<{ runId: string }>
}

function withMockShopfloor(overrides: ShopfloorOverrides = {}) {
  return function MockShopfloorDecorator(Story: React.ComponentType): React.JSX.Element {
    React.useEffect(() => {
      const original = (window as Window & { shopfloor?: typeof window.shopfloor }).shopfloor

      ;(window as Window & { shopfloor?: typeof window.shopfloor }).shopfloor = {
        projects: {
          register: async (path: string) => ({ ...sampleProject, path }),
          list: async () => [sampleProject],
          openDialog: async () => sampleProject,
          clone: async () => sampleProject,
          createPractice: async () => sampleProject,
          createSample: async () => ({ project: sampleProject, taskId: 't' }),
          createNew: async () => sampleProject,
          getFacts: async () => ({ hasPipelines: false, testCommand: 'npm test', hasRemote: true }),
          createYaml: async () => undefined
        },
        tasks: {
          update: async () => { throw new Error('Not available in Storybook') },
          delete: async () => undefined,
          create: overrides.tasksCreate ?? (async (_pid, input) => ({
            id: `task-new-${Date.now()}`,
            projectId: 'proj-1',
            title: input.title,
            description: input.description,
            status: 'waiting' as const,
            stage: 'backlog' as const,
            started: false,
            noChanges: false,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            sourceIssueNumber: null,
            sourceIssueUrl: null
          })),
          list: overrides.tasksList ?? (async () => []),
          getImages: async () => [],
          attachItem: async () => { throw new Error('Not available in Storybook') },
          getItem: async () => null
        },
        grading: {
          runNow: async () => [],
          getLatest: async () => null,
          getHistory: async () => []
        },
        improvement: {
          listNotifications: async () => [],
          dismissNotification: async () => {},
          onNotificationCreated: () => () => {}
        },
        toolServers: { list: async () => ({}), save: async () => ({}), remove: async () => ({}), test: async () => [] },
        images: { read: async () => '' },
        runs: {
          getMessages: async () => [],
          submit: overrides.runsSubmit ?? (async () => ({ runId: `run-${Date.now()}` })),
          get: overrides.runsGet ?? (async () => null),
          stop: () => Promise.resolve(true),
          listFiles: () => Promise.resolve([{ path: 'hello.txt', change: 'added', empty: false }]),
          openWork: () => Promise.resolve(),
          deleteWork: () => Promise.resolve(),
          addToProject: () => Promise.resolve('main'),
      resolveGate: async () => true,
          getLatest: async () => null,
          manualTakeover: async () => undefined,
          getActivePauses: async () => [],
          getLimit: async () => 1,
          setLimit: async () => undefined,
          listMerged: async () => [],
          flagHeldAfterMerge: async () => ({
            id: 'flag-1',
            runId: '',
            source: 'manual' as const,
            status: 'active' as const,
            rationale: null,
            createdAt: Date.now(),
            resolvedAt: null
          })
        },
        rules: {
          draftFromText: async () => ({ instructionText: '', check: null, reasoning: '' }),
        },
        starts: { list: async () => [], setOn: async () => undefined, answer: async () => undefined, renamePipeline: async () => undefined },
        heldAfterMerge: {
          listPending: async () => [],
          confirm: async () => undefined,
          reject: async () => undefined
        },
        ruleOverrides: {
          listForRun: async () => []
        },
        rewriteSkillProposals: {
          list: async () => [],
          approve: async () => {
            throw new Error('not used in this story')
          },
          reject: async () => {
            throw new Error('not used in this story')
          },
          onCreated: () => () => undefined
        },
        metrics: {
          getPipeline: async () => ({
            pipelineName: 'default',
            runCount: 0,
            effectiveness: { runCount: 0, noReworkRate: null, mergedCount: 0, heldRate: null, flaggedRate: null },
            efficiency: { runCount: 0, avgDurationMs: null, totalDurationMs: null, totalInputTokens: null, totalOutputTokens: null },
            nodes: []
          })
        },
        evaluation: {
          run: async () => ({ pipelineName: 'default', results: [] })
        },
        settings: {
          setTheme: async () => undefined,
          getTheme: async () => 'system' as const,
          setExperienceLevel: async () => undefined,
          getExperienceLevel: async () => 'familiar' as const
        },
        providers: {
          ping: async () => true,
          testConnection: async () => true,
          listModels: async () => [],
          listEvaluationModels: async () => [],
          pingAll: async () => [],
          saveKey: async () => undefined,
          hasKey: async () => false,
          clearKey: async () => undefined,
          getConfig: async () => ({}),
          saveConfig: async () => undefined,
          onStatusChanged: () => () => undefined
        },
        worktrees: {
          listSessions: async () => [],
          cleanupOrphans: async () => undefined,
          getForRun: async () => null
        },
        pipeline: {
          load: async () => ({ projectName: '', pipelines: { default: { steps: [] } }, activePipeline: 'default' }),
          update: async () => undefined,
          resolveConflict: async () => undefined,
          getSource: async () => '',
          saveSource: async () => ({ ok: true as const }),
          onUpdated: () => () => undefined,
          onConflict: () => () => undefined,
          generateFromDescription: async () => ({ ok: false, message: 'not available in this story' })
        },
        waves: {
          getSteps: async () => [],
          getSummary: async () => ({ runId: '', totalInputTokens: null, totalOutputTokens: null, steps: [], previousWave: null }),
          getStepRunCounts: async () => []
        },
        exercises: {
          open: async () => { throw new Error('Not available in Storybook') },
          list: async () => [],
          submit: async () => ({ passed: false, output: '' }),
          getXp: async () => 0
        },
        recommendations: {
          list: async () => [],
          dismiss: async () => undefined,
          onReady: () => () => undefined
        },
        github: {
          status: async () => ({ connected: false, browserSignIn: false }),
          connectToken: async () => {},
          getProjectSetup: async () => ({
            connected: false,
            browserSignIn: false,
            login: null,
            repo: null,
            originUrl: null,
            originRepo: null,
            hasCommits: true,
            opensPullRequests: false,
            suggestedName: 'project'
          }),
          connectRepo: async () => {},
          createRepo: async () => {},
          startDeviceFlow: async () => ({
            deviceCode: '',
            userCode: '',
            verificationUri: '',
            expiresIn: 0,
            interval: 5
          }),
          pollDeviceFlow: async () => ({ status: 'pending' as const }),
          disconnect: async () => undefined,
          listIssues: async () => [],
          listLabels: async () => [],
          listPullRequests: async () => [],
          getPullRequestDiff: async () => [],
          listReviewComments: async () => [],
          postReviewComment: async () => { throw new Error('Not available in Storybook') },
          submitReview: async () => ({ id: 1, state: 'APPROVED', url: '' }),
          mergePullRequest: async () => ({ merged: true, sha: '', message: '', runId: null }),
          getCheckRuns: async () => [],
          getDeploymentStatuses: async () => [],
          getPullRequestChecksSummary: async () => ({
            headSha: '',
            checkRuns: [],
            deploymentStatuses: [],
            hasFailure: false
          }),
          generateComprehensionQuestion: async () => ({ ok: false, message: 'Not available in this story' }),
          checkComprehensionAnswer: async () => ({ ok: false, message: 'Not available in this story' })
        },
        updater: {
          check: async () => ({ available: false, currentVersion: '0.1.0', latestVersion: '0.1.0' }),
          download: async () => undefined,
          install: async () => undefined,
          onDownloaded: () => () => undefined
        },
        techDebt: {
          get: async () => ({ canCheck: false, problems: [], checks: [] }),
          check: async () => ({ canCheck: false, problems: [], checks: [] }),
          getTooling: async () => ({ tools: [] }),
          saveTooling: async () => undefined
        },
        app: {
          getVersion: async () => '0.1.0',
          getSystem: async () => 'Ubuntu 24.04, x64'
        },
        authorizedTargets: { get: async () => ({ list: null, refused: [] }), save: async () => { throw new Error('Not available in Storybook') } },
        vault: {
          state: async () => ({ exists: false, unlocked: false, systemUnlock: false, systemProblem: null, lockAfterMinutes: 15, damage: null }),
          create: async () => undefined,
          unlock: async () => undefined,
          unlockWithSystem: async () => undefined,
          lock: async () => undefined,
          list: async () => [],
          warnings: async () => [],
          dismissWarning: async () => undefined,
          users: async () => [],
          value: async () => '',
          copy: async () => 30,
          add: async () => { throw new Error('Not available in Storybook') },
          edit: async () => { throw new Error('Not available in Storybook') },
          remove: async () => undefined,
          readImport: async () => null,
          openImport: async () => { throw new Error('Not available in Storybook') },
          addImported: async () => 0,
          deleteImported: async () => undefined,
          forgetImport: async () => undefined,
          exportTo: async () => null,
          setLockAfter: async () => undefined,
          changePassword: async () => undefined,
          setSystemUnlock: async () => undefined,
          useSecondCopy: async () => undefined,
          onChange: () => () => undefined
        },
        runSpace: {
          get: async () => { throw new Error('Not available in Storybook') },
          saveLimits: async () => undefined,
          start: async () => undefined,
          stop: async () => undefined,
          setUp: async () => undefined,
          record: async () => { throw new Error('Not available in Storybook') },
          saveSnapshot: async () => { throw new Error('Not available in Storybook') },
          compareSnapshot: async () => ({ deleted: [], restored: [] }),
          restoreSnapshot: async () => ({ deleted: [], restored: [] }),
          deleteSnapshot: async () => undefined,
          onEvent: () => () => undefined
        },
        toolLessons: { progress: async () => [], save: async () => undefined, practice: async () => 'sh practice.sh' },
        schematics: {
          list: async () => [],
          open: async () => { throw new Error('Not available in Storybook') },
          mark: async () => null,
          save: async () => null,
          create: async () => { throw new Error('Not available in Storybook') },
          importKicad: async () => null,
          exportFile: async () => null
        },
        board: Object.fromEntries(BOARD_METHODS.map((method) => [method, async () => plainBoard()])) as unknown as BoardApi,
        captures: {
          list: async () => [],
          open: async () => { throw new Error('Not available in Storybook') },
          pick: async () => null,
          sample: async () => { throw new Error('Not available in Storybook') },
          recordSetup: async () => ({ cards: [], missing: null, asksPassword: false }),
          record: async () => null,
          stopRecording: async () => undefined,
          talks: async () => [],
          view: async () => { throw new Error('Not available in Storybook') },
          more: async () => { throw new Error('Not available in Storybook') },
          rows: async () => [],
          packet: async () => { throw new Error('Not available in Storybook') },
          find: async () => null,
          follow: async () => { throw new Error('Not available in Storybook') },
          item: async () => { throw new Error('Not available in Storybook') },
          evidence: async () => { throw new Error('Not available in Storybook') },
          close: async () => undefined,
          onProgress: () => () => undefined
        },
        toolLibrary: {
          list: async () => ({ entries: [], problems: [] }),
          create: async () => { throw new Error('Not available in Storybook') },
          change: async (_projectId, entry) => entry,
          approve: async (_projectId, entry) => entry,
          copy: async () => { throw new Error('Not available in Storybook') },
          importFile: async () => null,
          exportFile: async () => null,
          findUses: async () => ({ text: '', uses: [], unread: [] }),
          updateDesigns: async () => undefined,
          delete: async () => null
        },
        library: {
          listItems: async () => [],
          getItem: async () => null,
          createItem: async (input) => ({
            id: 'lib-item-1',
            kind: input.kind,
            name: input.name,
            content: input.content,
            version: 1,
            createdAt: Date.now(),
            updatedAt: Date.now()
          }),
          updateItem: async () => { throw new Error('Not available in Storybook') },
          listProjects: async () => [],
          takeNewVersion: async () => { throw new Error('Not available in Storybook') },
          listLocalCopies: async () => [],
          getLocalCopy: async () => null,
          copyItemIntoProject: async () => ({
            id: 'lib-copy-1',
            originItemId: '',
            originVersion: 1,
            kind: 'rule' as const,
            name: '',
            content: '',
            isDirty: false,
            createdAt: Date.now(),
            updatedAt: Date.now()
          }),
          updateLocalCopy: async () => ({
            id: 'lib-copy-1',
            originItemId: '',
            originVersion: 1,
            kind: 'rule' as const,
            name: '',
            content: '',
            isDirty: true,
            createdAt: Date.now(),
            updatedAt: Date.now()
          }),
          publishLocalCopyBack: async () => ({
            item: {
              id: 'lib-item-1',
              kind: 'rule' as const,
              name: '',
              content: '',
              version: 2,
              createdAt: Date.now(),
              updatedAt: Date.now()
            },
            copy: {
              id: 'lib-copy-1',
              originItemId: 'lib-item-1',
              originVersion: 2,
              kind: 'rule' as const,
              name: '',
              content: '',
              isDirty: false,
              createdAt: Date.now(),
              updatedAt: Date.now()
            }
          }),
          pickImportDirectory: async () => null,
          importClaudeDirectory: async () => [],
          importCursorDirectory: async () => [],
          commitImport: async () => ({ committed: [], failed: [] }),
          suggestContent: async () => ({ ok: false as const, message: 'Not wired in this story.' })
        },
        terminal: {
          open: async () => ({ sessionId: 'mock-terminal-1' }),
          write: async () => undefined,
          resize: async () => undefined,
          close: async () => undefined,
          onData: () => () => undefined,
          onExit: () => () => undefined
        },
        files: {
          list: async () => [],
          read: async () => ({ content: '', binary: false }),
          readAtHead: async () => ({ content: null }),
          write: async () => undefined,
          create: async () => undefined,
          delete: async () => undefined,
          rename: async () => undefined,
          watch: async () => undefined,
          unwatch: async () => undefined,
          onChanged: () => () => undefined
        },
        devServer: {
          getOutput: async () => [],
          watch: async () => undefined,
          unwatch: async () => undefined,
          onData: () => () => undefined,
          getStatus: async () => null,
          start: async () => ({ started: false, port: null }),
          stop: async () => undefined,
          hasStartScript: async () => false
        },
        courses: {
          create: async () => '',
          copy: async () => '',
          update: async () => undefined,
          delete: async () => undefined,
          export: async () => ({ versionStamp: '', filePath: '' }),
          commandsToAllow: async () => [],
          allowCommands: async () => undefined,
          import: async () => ({ courseId: '', reconciliation: { droppedLessonTitles: [], addedLessonCount: 0 } }),
          get: async () => null,
          setDefaultTutorRulesRef: async () => undefined,
          getGraph: async () => ({ nodes: [], edges: [] }),
          saveGraph: async () => undefined,
          deleteLesson: async () => undefined,
          setSandboxMode: async () => undefined,
          getTrackDefinitions: async () => [],
          saveTrackDefinitions: async () => undefined,
          list: async () => [],
          getSidebar: async () => ({
            courseTitle: '',
            lessons: [],
            trackChoice: null,
            currentTrack: null,
            totalLessons: 0,
            completedLessons: 0,
            courseComplete: false
          }),
          chooseTrack: async () => undefined,
          completeLesson: async () => undefined,
          getEnrollment: async () => ({
            enrollmentId: '',
            currentTrack: null,
            realProjectId: null,
            lastSeenVersionStamp: null
          }),
          setRealProject: async () => undefined,
          openExportDialog: async () => null,
          openImportDialog: async () => null
        },
        tutorRules: {
          get: async () => null,
          save: async () => undefined,
          checkFileWrite: async () => ({ allowed: true, reason: null })
        },
        lessonContent: {
          listBlocks: async () => [],
          saveBlocks: async () => undefined,
          generateFromDescription: async () => ({ ok: false, message: 'Not available in Storybook' }),
          gradeOpenEnded: async () => ({ ok: false, message: 'Not available in Storybook' })
        },
        lessonActivity: {
          list: async () => [],
          recordAsk: async () => ({ id: '', lessonId: '', actor: 'learner' as const, kind: 'ask' as const, content: '', createdAt: 0 })
        },
        tutorAgent: {
          invokeFileWrite: async () => ({ entries: [], blocked: false })
        },
        codeTask: {
          listStages: async () => [],
          saveStages: async () => [],
          dryRunStage: async () => ({ passed: true, output: '' }),
          submitStage: async () => ({ passed: true, output: '' }),
          getFiles: async () => ({ starting: [], check: [], solution: [] }),
          saveFiles: async () => undefined
        }
      }

      return () => {
        ;(window as Window & { shopfloor?: typeof window.shopfloor }).shopfloor = original
      }
    }, [])

    return <Story />
  }
}

// ---------------------------------------------------------------------------
// window.electron IPC mock helper
// ---------------------------------------------------------------------------

interface ElectronMockOptions {
  /** Messages to replay into the IPC stream after mount */
  replayMessages?: Array<{ channel: string; payload: unknown; delayMs?: number }>
}

function withMockElectron(options: ElectronMockOptions = {}) {
  return function MockElectronDecorator(Story: React.ComponentType): React.JSX.Element {
    React.useEffect(() => {
      type Listener = (event: unknown, ...args: unknown[]) => void
      const listeners: Record<string, Listener[]> = {}

      const mockIpcRenderer = {
        on(channel: string, listener: Listener): () => void {
          listeners[channel] ??= []
          listeners[channel].push(listener)
          return () => {
            listeners[channel] = (listeners[channel] ?? []).filter((l) => l !== listener)
          }
        },
        once(channel: string, listener: Listener): () => void {
          const wrapper: Listener = (...args) => {
            listener(...args)
            listeners[channel] = (listeners[channel] ?? []).filter((l) => l !== wrapper)
          }
          listeners[channel] ??= []
          listeners[channel].push(wrapper)
          return () => {
            listeners[channel] = (listeners[channel] ?? []).filter((l) => l !== wrapper)
          }
        },
        removeAllListeners(channel: string): void {
          delete listeners[channel]
        },
        send: () => undefined,
        invoke: async () => undefined
      }

      const originalElectron = (window as Window & { electron?: typeof window.electron }).electron

      ;(window as Window & { electron?: typeof window.electron }).electron = {
        ipcRenderer: mockIpcRenderer as unknown as typeof window.electron.ipcRenderer,
        process: { versions: {} } as unknown as typeof window.electron.process
      } as typeof window.electron

      // Replay messages
      const timers: ReturnType<typeof setTimeout>[] = []
      if (options.replayMessages) {
        for (const { channel, payload, delayMs = 0 } of options.replayMessages) {
          const timer = setTimeout(() => {
            const channelListeners = listeners[channel] ?? []
            for (const l of channelListeners) {
              l(null, payload)
            }
          }, delayMs)
          timers.push(timer)
        }
      }

      return () => {
        for (const timer of timers) clearTimeout(timer)
        ;(window as Window & { electron?: typeof window.electron }).electron = originalElectron
      }
    }, [])

    return <Story />
  }
}

// ---------------------------------------------------------------------------
// Wrapper — renders ProjectTasks in a MemoryRouter at a known project path
// ---------------------------------------------------------------------------

function ProjectTasksWrapper(): React.JSX.Element {
  return (
    <StoreInit projects={[sampleProject]}>
      <MemoryRouter initialEntries={['/projects/proj-1/tasks']}>
        <Routes>
          <Route path="projects/:id/tasks" element={<ProjectTasks />} />
        </Routes>
      </MemoryRouter>
    </StoreInit>
  )
}

// ---------------------------------------------------------------------------
// Streaming token messages for the running story
// ---------------------------------------------------------------------------

function makeTokenMessages(runId: string, stepName: string): Array<{ channel: string; payload: unknown; delayMs?: number }> {
  const tokens = [
    'Reading', ' existing', ' code', '…\n',
    'Found', ' src/components/Theme', 'Toggle.tsx','\n',
    'Adding', ' dark', ' mode', ' toggle', ' to', ' sidebar', '…\n',
    'Writing', ' updated', ' component', '…\n',
    'Done', '.'
  ]

  const messages: Array<{ channel: string; payload: unknown; delayMs?: number }> = [
    {
      channel: IPC_CHANNELS.RUN_STEP_STARTED,
      payload: { runId, stepName },
      delayMs: 100
    }
  ]

  tokens.forEach((token, i) => {
    const msg: AgentMessage = {
      id: `msg-${i}`,
      runId,
      stepName,
      role: 'assistant',
      type: 'token',
      content: token,
      timestamp: now + i * 150
    }
    messages.push({ channel: IPC_CHANNELS.RUN_MESSAGE, payload: msg, delayMs: 200 + i * 150 })
  })

  messages.push({
    channel: IPC_CHANNELS.RUN_STEP_STARTED,
    payload: { runId, stepName: 'run-tests' },
    delayMs: 200 + tokens.length * 150 + 300
  })

  const stdoutMsg: AgentMessage = {
    id: 'msg-stdout-1',
    runId,
    stepName: 'run-tests',
    role: 'tool',
    type: 'shell-stdout',
    content: '  ✔ ThemeToggle renders correctly (3ms)',
    timestamp: now + 5000
  }
  messages.push({ channel: IPC_CHANNELS.RUN_MESSAGE, payload: stdoutMsg, delayMs: 200 + tokens.length * 150 + 600 })

  return messages
}

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

const meta: Meta = {
  title: 'Tasks/TaskSubmission',
  parameters: {
    layout: 'fullscreen'
  },
  decorators: [
    (Story) => (
      <div style={{ height: '100vh', backgroundColor: 'var(--color-bg)' }}>
        <Story />
      </div>
    )
  ]
}

export default meta

// ---------------------------------------------------------------------------
// 1. Empty task list
// ---------------------------------------------------------------------------

export const EmptyTaskList: StoryObj = {
  name: 'Empty task list',
  decorators: [
    withMockElectron(),
    withMockShopfloor({ tasksList: async () => [] })
  ],
  render: () => <ProjectTasksWrapper />
}

export const EmptyTaskListDark: StoryObj = {
  name: 'Empty task list (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [
    withMockElectron(),
    withMockShopfloor({ tasksList: async () => [] })
  ],
  render: () => <ProjectTasksWrapper />
}

// ---------------------------------------------------------------------------
// 2. Task list with pending tasks
// ---------------------------------------------------------------------------

export const PendingTasks: StoryObj = {
  name: 'Pending tasks',
  decorators: [
    withMockElectron(),
    withMockShopfloor({ tasksList: async () => [pendingTask, { ...pendingTask, id: 'task-1b', title: 'Refactor auth module', description: 'Extract auth logic into a dedicated service layer.' }] })
  ],
  render: () => <ProjectTasksWrapper />
}

export const PendingTasksDark: StoryObj = {
  name: 'Pending tasks (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [
    withMockElectron(),
    withMockShopfloor({ tasksList: async () => [pendingTask] })
  ],
  render: () => <ProjectTasksWrapper />
}

// ---------------------------------------------------------------------------
// 3. Running task with live streaming output
// ---------------------------------------------------------------------------

const streamingMessages = makeTokenMessages(activeRun.id, 'implement-changes')

export const RunningTaskLiveOutput: StoryObj = {
  name: 'Running task — live streaming output',
  decorators: [
    withMockElectron({ replayMessages: streamingMessages }),
    withMockShopfloor({
      tasksList: async () => [runningTask, pendingTask],
      runsGet: async (taskId) => taskId === 'task-2' ? activeRun : null
    })
  ],
  render: () => <ProjectTasksWrapper />
}

export const RunningTaskLiveOutputDark: StoryObj = {
  name: 'Running task — live streaming output (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [
    withMockElectron({ replayMessages: streamingMessages }),
    withMockShopfloor({
      tasksList: async () => [runningTask],
      runsGet: async (taskId) => taskId === 'task-2' ? activeRun : null
    })
  ],
  render: () => <ProjectTasksWrapper />
}

// ---------------------------------------------------------------------------
// 4. Completed task — success state
// ---------------------------------------------------------------------------

const completedMessages: Array<{ channel: string; payload: unknown; delayMs?: number }> = [
  { channel: IPC_CHANNELS.RUN_STEP_STARTED, payload: { runId: successRun.id, stepName: 'write-docs' }, delayMs: 100 },
  {
    channel: IPC_CHANNELS.RUN_MESSAGE,
    payload: { id: 'm1', runId: successRun.id, stepName: 'write-docs', role: 'assistant', type: 'token', content: 'Writing README…', timestamp: now },
    delayMs: 200
  },
  { channel: IPC_CHANNELS.RUN_STEP_COMPLETED, payload: { runId: successRun.id, stepName: 'write-docs', success: true }, delayMs: 400 },
  { channel: IPC_CHANNELS.RUN_COMPLETED, payload: { runId: successRun.id }, delayMs: 500 }
]

export const CompletedTaskSuccess: StoryObj = {
  name: 'Completed task — success state',
  decorators: [
    withMockElectron({ replayMessages: completedMessages }),
    withMockShopfloor({
      tasksList: async () => [successTask, pendingTask],
      runsGet: async (taskId) => taskId === 'task-3' ? successRun : null
    })
  ],
  render: () => <ProjectTasksWrapper />
}

export const CompletedTaskSuccessDark: StoryObj = {
  name: 'Completed task — success state (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [
    withMockElectron({ replayMessages: completedMessages }),
    withMockShopfloor({
      tasksList: async () => [successTask],
      runsGet: async (taskId) => taskId === 'task-3' ? successRun : null
    })
  ],
  render: () => <ProjectTasksWrapper />
}

// ---------------------------------------------------------------------------
// 5. Form validation error state (submit rejected)
// ---------------------------------------------------------------------------

export const FormValidationError: StoryObj = {
  name: 'Form — submission error',
  decorators: [
    withMockElectron(),
    withMockShopfloor({
      tasksList: async () => [pendingTask],
      tasksCreate: async () => {
        throw new Error('Title already exists for this project')
      }
    })
  ],
  render: () => <ProjectTasksWrapper />
}

export const FormValidationErrorDark: StoryObj = {
  name: 'Form — submission error (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [
    withMockElectron(),
    withMockShopfloor({
      tasksList: async () => [],
      tasksCreate: async () => {
        throw new Error('Title already exists for this project')
      }
    })
  ],
  render: () => <ProjectTasksWrapper />
}

// ---------------------------------------------------------------------------
// 6. Run error state
// ---------------------------------------------------------------------------

const runFailedMessages: Array<{ channel: string; payload: unknown; delayMs?: number }> = [
  { channel: IPC_CHANNELS.RUN_STEP_STARTED, payload: { runId: failedRun.id, stepName: 'run-migration' }, delayMs: 100 },
  {
    channel: IPC_CHANNELS.RUN_MESSAGE,
    payload: { id: 'e1', runId: failedRun.id, stepName: 'run-migration', role: 'tool', type: 'shell-stderr', content: 'ERROR: relation "user_preferences" already exists', timestamp: now },
    delayMs: 200
  },
  { channel: IPC_CHANNELS.RUN_STEP_COMPLETED, payload: { runId: failedRun.id, stepName: 'run-migration', success: false }, delayMs: 400 },
  { channel: IPC_CHANNELS.RUN_FAILED, payload: { runId: failedRun.id, error: failedRun.error }, delayMs: 500 }
]

export const RunErrorState: StoryObj = {
  name: 'Run — error / failed state',
  decorators: [
    withMockElectron({ replayMessages: runFailedMessages }),
    withMockShopfloor({
      tasksList: async () => [failedTask, pendingTask],
      runsGet: async (taskId) => taskId === 'task-4' ? failedRun : null
    })
  ],
  render: () => <ProjectTasksWrapper />
}

export const RunErrorStateDark: StoryObj = {
  name: 'Run — error / failed state (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [
    withMockElectron({ replayMessages: runFailedMessages }),
    withMockShopfloor({
      tasksList: async () => [failedTask],
      runsGet: async (taskId) => taskId === 'task-4' ? failedRun : null
    })
  ],
  render: () => <ProjectTasksWrapper />
}

// ---------------------------------------------------------------------------
// Viewports — representative story at each width
// ---------------------------------------------------------------------------

export const Viewport375: StoryObj = {
  name: 'Viewport — 375px (mobile)',
  decorators: [
    withMockElectron(),
    withMockShopfloor({ tasksList: async () => [pendingTask, successTask] })
  ],
  render: () => <ProjectTasksWrapper />,
  globals: {
    viewport: {
      value: 'mobile',
      isRotated: false
    }
  }
}

export const Viewport768: StoryObj = {
  name: 'Viewport — 768px (tablet)',
  decorators: [
    withMockElectron(),
    withMockShopfloor({ tasksList: async () => [pendingTask, runningTask, successTask] })
  ],
  render: () => <ProjectTasksWrapper />,
  globals: {
    viewport: {
      value: 'tablet',
      isRotated: false
    }
  }
}

export const Viewport1280: StoryObj = {
  name: 'Viewport — 1280px',
  decorators: [
    withMockElectron(),
    withMockShopfloor({ tasksList: async () => [pendingTask, runningTask, successTask] })
  ],
  render: () => <ProjectTasksWrapper />,
  globals: {
    viewport: {
      value: 'compact',
      isRotated: false
    }
  }
}

export const Viewport1440: StoryObj = {
  name: 'Viewport — 1440px',
  decorators: [
    withMockElectron(),
    withMockShopfloor({ tasksList: async () => [pendingTask, runningTask, successTask, failedTask] })
  ],
  render: () => <ProjectTasksWrapper />,
  globals: {
    viewport: {
      value: 'standard',
      isRotated: false
    }
  }
}

export const Viewport1920: StoryObj = {
  name: 'Viewport — 1920px',
  decorators: [
    withMockElectron(),
    withMockShopfloor({ tasksList: async () => [pendingTask, runningTask, successTask, failedTask] })
  ],
  render: () => <ProjectTasksWrapper />,
  globals: {
    viewport: {
      value: 'wide',
      isRotated: false
    }
  }
}
