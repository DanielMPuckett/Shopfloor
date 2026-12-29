import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { Project, Task, Run, RunPause } from '@shared/ipc-types'

// hubStore.ts calls `window.shopfloor.*` directly (no React/DOM needed) —
// vitest's default `environment: 'node'` (vitest.config.ts) has no `window`
// global, so it's stubbed here the same way the preload bridge would expose
// it in Electron.
function installShopfloorMock(overrides: {
  tasksByProject: Record<string, Task[]>
  runsByTaskId: Record<string, Run | null>
  pausesByProject: Record<string, RunPause[]>
}): void {
  ;(globalThis as unknown as { window: unknown }).window = {
    shopfloor: {
      tasks: {
        list: vi.fn(async (projectId: string) => overrides.tasksByProject[projectId] ?? [])
      },
      runs: {
        get: vi.fn(async (taskId: string) => overrides.runsByTaskId[taskId] ?? null),
        getActivePauses: vi.fn(async (projectId: string) => overrides.pausesByProject[projectId] ?? [])
      },
      starts: { list: vi.fn(async () => []) },
      github: {
        listPullRequests: vi.fn(async () => []),
        getPullRequestChecksSummary: vi.fn(async () => ({ hasFailure: false }))
      }
    }
  }
}

function makeProject(id: string, name: string): Project {
  return { id, name, path: `/mock/${id}`, createdAt: Date.now(), updatedAt: Date.now() }
}

function makeTask(id: string, projectId: string, title: string, status: Task['status']): Task {
  return {
    id,
    projectId,
    title,
    description: '',
    status,
    stage: 'running',
    started: true,
    noChanges: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    sourceIssueNumber: null,
    sourceIssueUrl: null
  }
}

function makeRun(id: string, taskId: string, status: Run['status']): Run {
  return {
    id,
    taskId,
    status,
    branchName: null,
    branchUrl: null,
    startedAt: Date.now(),
    completedAt: null,
    error: null, noChanges: false, pipelineName: 'default', startedBy: null,
    stopped: false
  }
}

function makePause(id: string, runId: string, stepName: string, gateKind: RunPause['gateKind']): RunPause {
  return {
    id,
    runId,
    stepName,
    gateKind,
    contextJson: '{}',
    createdAt: Date.now(),
    resolvedAt: null
  }
}

describe('hubStore', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  // Ticket QA note (M3-07b): a file-overlap pause on one project's run,
  // while a *different* project has a queued run, must attribute both
  // correctly on the Hub side — neither crowds out or misattributes the
  // other.
  it('attributes a file-overlap pause on one project and a queued run on another project correctly', async () => {
    const projectA = makeProject('proj-a', 'Project A')
    const projectB = makeProject('proj-b', 'Project B')

    const taskA1 = makeTask('task-a1', 'proj-a', 'Paused task', 'needs-you')
    const runA1 = makeRun('run-a1', 'task-a1', 'running')
    const pauseA1 = makePause('pause-1', 'run-a1', 'build', 'file-overlap')

    const taskB1 = makeTask('task-b1', 'proj-b', 'Queued task', 'waiting')
    const runB1 = makeRun('run-b1', 'task-b1', 'queued')

    installShopfloorMock({
      tasksByProject: { 'proj-a': [taskA1], 'proj-b': [taskB1] },
      runsByTaskId: { 'task-a1': runA1, 'task-b1': runB1 },
      pausesByProject: { 'proj-a': [pauseA1], 'proj-b': [] }
    })

    const { useHubStore } = await import('../hubStore')
    await useHubStore.getState().refresh([projectA, projectB])

    const items = useHubStore.getState().items

    const pausedItem = items.find((i) => i.kind === 'paused-run')
    expect(pausedItem).toBeDefined()
    expect(pausedItem?.projectId).toBe('proj-a')
    expect(pausedItem?.title).toBe('Paused task')
    expect(pausedItem?.to).toBe('/projects/proj-a/tasks?taskId=task-a1')
    expect(pausedItem?.detail).toContain('File overlap')

    const queuedItem = items.find((i) => i.kind === 'queued-run')
    expect(queuedItem).toBeDefined()
    expect(queuedItem?.projectId).toBe('proj-b')
    expect(queuedItem?.title).toBe('Queued task')
    expect(queuedItem?.to).toBe('/projects/proj-b/tasks?taskId=task-b1')

    // Cross-attribution never happens: project A has no queued-run item,
    // project B has no paused-run item.
    expect(items.some((i) => i.kind === 'queued-run' && i.projectId === 'proj-a')).toBe(false)
    expect(items.some((i) => i.kind === 'paused-run' && i.projectId === 'proj-b')).toBe(false)

    expect(useHubStore.getState().failedProjectNames).toEqual([])
  })

  it('sorts a paused-run item ahead of a queued-run item within the same project', async () => {
    const project = makeProject('proj-a', 'Project A')

    const pausedTask = makeTask('task-1', 'proj-a', 'Paused task', 'needs-you')
    const pausedRun = makeRun('run-1', 'task-1', 'running')
    const pause = makePause('pause-1', 'run-1', 'build', 'risky-action')

    const queuedTask = makeTask('task-2', 'proj-a', 'Queued task', 'waiting')
    const queuedRun = makeRun('run-2', 'task-2', 'queued')

    installShopfloorMock({
      tasksByProject: { 'proj-a': [pausedTask, queuedTask] },
      runsByTaskId: { 'task-1': pausedRun, 'task-2': queuedRun },
      pausesByProject: { 'proj-a': [pause] }
    })

    const { useHubStore } = await import('../hubStore')
    await useHubStore.getState().refresh([project])

    const kinds = useHubStore.getState().items.map((i) => i.kind)
    expect(kinds.indexOf('paused-run')).toBeLessThan(kinds.indexOf('queued-run'))
  })

  it('counts live runs per project without paused ones, and says when it was last active', async () => {
    const busy = makeProject('proj-a', 'Busy')
    const idle = makeProject('proj-b', 'Idle')

    installShopfloorMock({
      tasksByProject: {
        'proj-a': [
          makeTask('task-1', 'proj-a', 'Paused', 'needs-you'),
          makeTask('task-2', 'proj-a', 'Running', 'running'),
          makeTask('task-3', 'proj-a', 'Queued', 'waiting'),
          { ...makeTask('task-4', 'proj-a', 'Finished', 'done'), updatedAt: 9e12 }
        ]
      },
      runsByTaskId: {
        'task-1': makeRun('run-1', 'task-1', 'running'),
        'task-2': makeRun('run-2', 'task-2', 'running'),
        'task-3': makeRun('run-3', 'task-3', 'queued'),
        'task-4': makeRun('run-4', 'task-4', 'success')
      },
      pausesByProject: { 'proj-a': [makePause('pause-1', 'run-1', 'build', 'risky-action')] }
    })

    const { useHubStore } = await import('../hubStore')
    await useHubStore.getState().refresh([busy, idle])

    expect(useHubStore.getState().activity).toEqual({
      'proj-a': { running: 1, queued: 1, lastActiveAt: 9e12 },
      'proj-b': { running: 0, queued: 0, lastActiveAt: null }
    })
  })
})
