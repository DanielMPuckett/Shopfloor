import { create } from 'zustand'
import { dismissRun, dismissedRuns } from '@renderer/lib/dismissed-runs'
import { relativeTime } from '@renderer/lib/relative-time'
import { isUnfinished } from '@renderer/lib/task-status'
import type { AutomaticStartRef, Project, RunPause, Task } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// hubStore — M3-07. Aggregates the cross-project "needs you" list the Hub
// page (Hub.tsx) renders and the TopBar's Hub count reads, so both can
// share one fan-out instead of each re-fetching independently.
//
// Fan-out pattern: same reasoning as CrossProjectBoard.tsx (M3-08) — there is
// no cross-project aggregation channel in the main process, so this fans out
// N parallel calls across `useAppStore().projects` using the existing,
// already-exposed IPC surface and merges the results here. No new IPC
// channels, handlers, or preload methods are added for this.
//
// Per project, four independently-best-effort fetches (one project's
// failure never blocks another's, and one kind of data's failure never
// blocks the others for the same project):
//   1. Failed and queued runs — tasks:list(projectId) for unfinished and failed tasks, then
//      runs:get(taskId) per task (M3-02's run-concurrency-service sets a
//      run's *persisted* `status` to 'queued' when it's over the project's
//      run limit — see run-concurrency-service.ts).
//   2. Open PRs — github:list-pull-requests(projectPath) (M3-04). Projects
//      without a configured GitHub repo reject here (resolveGithubRepo
//      throws in the main process) — caught and treated as "nothing to
//      show" for that project, not a failure worth a warning banner.
//   3. Failing CI/deploy — github:get-pull-request-checks-summary(projectPath,
//      prNumber) per open PR (M3-05), surfaced only when `hasFailure`.
//   4. Paused runs (M3-07b) — run:get-active-pauses(projectId, projectPath),
//      backed by the persisted `run_pauses` table (run-concurrency-service.ts),
//      now wired into every pause/resolve path in runner.ts. Unlike queued
//      runs, this survives an app restart — it's the durable counterpart to
//      the in-memory `RUN_GATE_PENDING` event GraphCanvas.tsx listens to live.
//      Attribution to a task (for the title + `?taskId=` link) reuses the
//      same tasks:list + runs:get fan-out as the queued-run fetch above,
//      matching active pauses' `runId` against each task's own run.
// ---------------------------------------------------------------------------

export type AttentionItemKind = 'failed-run' | 'open-pr' | 'failing-ci' | 'paused-run' | 'missed-start' | 'failed-start'

export interface AttentionItem {
  /** Stable, unique across the whole merged list. */
  id: string
  projectId: string
  projectName: string
  kind: AttentionItemKind
  title: string
  detail: string
  /** The page that answers it. */
  to: string
  /** A failed run stays until the person dismisses it. */
  runId?: string
  /** A paused run can be answered where it is listed. */
  pause?: RunPause
  /** What the paused run has changed so far. */
  changed?: string[]
  /** For a missed start, which can be answered on the spot. */
  start?: AutomaticStartRef
}

/** What a project is doing, for the Hub's project list. */
export interface ProjectActivity {
  running: number
  queued: number
  /** When a task or run last changed; null when the project has no tasks. */
  lastActiveAt: number | null
}

interface HubState {
  items: AttentionItem[]
  /** By project id. A project is missing until its first refresh finishes. */
  activity: Record<string, ProjectActivity>
  loading: boolean
  /** Project names where the queued-run fetch itself failed (a real error,
   *  not just "no GitHub repo configured") — shown as a quiet warning, same
   *  spirit as CrossProjectBoard's `failedProjects` banner. */
  failedProjectNames: string[]
  /** The project last picked in the task box, kept while the app is open. */
  taskProjectId: string | null
  setTaskProjectId: (projectId: string) => void
  refresh: (projects: Project[]) => Promise<void>
  dismissFailedRun: (item: AttentionItem) => void
}

/** Most urgent first: a paused run makes no progress until it is answered. */
const KIND_PRIORITY: Record<AttentionItemKind, number> = {
  'paused-run': 0,
  'failed-run': 1,
  'failed-start': 2,
  'missed-start': 3,
  'failing-ci': 4,
  'open-pr': 5
}

interface ProjectAttentionResult {
  items: AttentionItem[]
  /** Undefined when the project's tasks could not be read. */
  activity?: ProjectActivity
  /** True when the queued-run fetch or the paused-run fetch (both reuse
   *  tasks:list/runs:get) threw — not when a project simply has no GitHub
   *  repo configured. */
  taskFetchFailed: boolean
}

async function loadQueuedRunItems(
  project: Project
): Promise<{
  items: AttentionItem[]
  runningRunIds: string[]
  queued: number
  lastActiveAt: number | null
  failed: boolean
}> {
  try {
    const tasks = await window.shopfloor.tasks.list(project.id)
    const candidates = tasks.filter((t) => isUnfinished(t) || t.status === 'failed')
    const runResults = await Promise.allSettled(candidates.map((t) => window.shopfloor.runs.get(t.id)))

    const dismissed = dismissedRuns()
    let queued = 0
    const items: AttentionItem[] = []
    const runningRunIds: string[] = []
    runResults.forEach((result, i) => {
      if (result.status !== 'fulfilled' || result.value == null) return
      if (result.value.status === 'running') runningRunIds.push(result.value.id)
      // A queued run is waiting its turn, not for the person.
      if (result.value.status === 'queued') queued++
      if (result.value.status !== 'failed' || result.value.stopped || dismissed.has(result.value.id)) return
      const task = candidates[i]
      items.push({
        id: `failed:${result.value.id}`,
        runId: result.value.id,
        projectId: project.id,
        projectName: project.name,
        kind: 'failed-run',
        title: task.title,
        detail: 'Run failed',
        to: `/projects/${project.id}/tasks?taskId=${task.id}`
      })
    })
    return { items, runningRunIds, queued, lastActiveAt: tasks.length > 0 ? Math.max(...tasks.map((t) => t.updatedAt)) : null, failed: false }
  } catch {
    return { items: [], runningRunIds: [], queued: 0, lastActiveAt: null, failed: true }
  }
}

/** Human-readable label for a paused run's `gateKind` — keys mirror
 *  `StopGateKind` (shared/ipc-types.ts); an unrecognized/future kind falls
 *  back to the raw string rather than hiding the item. */
const GATE_KIND_LABELS: Partial<Record<string, string>> = {
  'human-gate': 'Human gate',
  'judgment-call': 'Judgment call',
  'rule-override': 'Rule override',
  'budget-exceeded': 'Budget exceeded',
  'stuck-retry': 'Stuck — retry limit reached',
  'risky-action': 'Risky action',
  'manual-takeover': 'Manual takeover',
  'handoff-stop': 'Handoff stop',
  'file-overlap': 'File overlap with another run',
  'tool-approval': 'Wants to use a tool',
  'secret-use': 'Wants to use a secret',
  'vault-locked': 'Needs the vault to be unlocked'
}

async function loadPausedRunItems(
  project: Project
): Promise<{ items: AttentionItem[]; pausedRunIds: string[]; failed: boolean }> {
  try {
    const pauses = await window.shopfloor.runs.getActivePauses(project.id, project.path)
    if (pauses.length === 0) return { items: [], pausedRunIds: [], failed: false }

    const tasks = await window.shopfloor.tasks.list(project.id)
    const candidates = tasks.filter(isUnfinished)
    const runResults = await Promise.allSettled(candidates.map((t) => window.shopfloor.runs.get(t.id)))

    const taskByRunId = new Map<string, Task>()
    runResults.forEach((result, i) => {
      if (result.status === 'fulfilled' && result.value != null) {
        taskByRunId.set(result.value.id, candidates[i])
      }
    })

    const items: AttentionItem[] = []
    for (const pause of pauses) {
      const task = taskByRunId.get(pause.runId)
      // A pause whose task isn't found (e.g. the task already finished some
      // other way) has nothing sensible to link to — skip it rather than
      // show a dead link.
      if (task == null) continue
      // The list is extra context, so a failure to read it hides only the list.
      const files = await window.shopfloor.runs.listFiles(pause.runId, project.path).catch(() => [])
      items.push({
        id: `pause:${pause.id}`,
        runId: pause.runId,
        pause,
        changed: files.map((f) => f.path),
        projectId: project.id,
        projectName: project.name,
        kind: 'paused-run',
        title: task.title,
        detail: `Paused: ${GATE_KIND_LABELS[pause.gateKind] ?? pause.gateKind}`,
        to: `/projects/${project.id}/tasks?taskId=${task.id}`
      })
    }
    return { items, pausedRunIds: pauses.map((p) => p.runId), failed: false }
  } catch {
    return { items: [], pausedRunIds: [], failed: true }
  }
}

async function loadGithubItems(project: Project): Promise<AttentionItem[]> {
  try {
    const prs = await window.shopfloor.github.listPullRequests(project.path)
    if (prs.length === 0) return []

    const items: AttentionItem[] = prs.map((pr) => ({
      id: `pr:${project.id}:${pr.number}`,
      projectId: project.id,
      projectName: project.name,
      kind: 'open-pr',
      title: `#${pr.number} ${pr.title}`,
      detail: pr.draft ? 'Draft PR' : `Open PR by ${pr.author}`,
      to: `/projects/${project.id}/review`
    }))

    const checksResults = await Promise.allSettled(
      prs.map((pr) => window.shopfloor.github.getPullRequestChecksSummary(project.path, pr.number))
    )
    checksResults.forEach((result, i) => {
      if (result.status !== 'fulfilled' || !result.value.hasFailure) return
      const pr = prs[i]
      items.push({
        id: `ci:${project.id}:${pr.number}`,
        projectId: project.id,
        projectName: project.name,
        kind: 'failing-ci',
        title: `#${pr.number} ${pr.title}`,
        detail: 'CI or deploy failing',
        to: `/projects/${project.id}/review`
      })
    })
    return items
  } catch {
    // No GitHub repo configured for this project, or an API error — either
    // way, nothing to surface for it. Not treated as a load failure: most
    // projects won't have GitHub configured, and warning about that on
    // every Hub load would be noise, not signal.
    return []
  }
}

/** Automatic starts that passed while Shopfloor was closed, or that failed. */
async function loadStartItems(project: Project): Promise<AttentionItem[]> {
  try {
    const starts = await window.shopfloor.starts.list(project.id)
    return starts.flatMap(({ pipelineName, entryPointId, missedAt, missedCount, problem }): AttentionItem[] => {
      const start = { projectId: project.id, pipelineName, entryPointId }
      const common = {
        projectId: project.id,
        projectName: project.name,
        title: pipelineName,
        to: `/projects/${project.id}/pipeline?pipeline=${encodeURIComponent(pipelineName)}`
      }
      const id = `${project.id}:${pipelineName}:${entryPointId}`
      return [
        ...(problem != null
          ? [{ ...common, id: `failed-start:${id}`, kind: 'failed-start' as const, detail: problem }]
          : []),
        ...(missedAt != null
          ? [{
              ...common,
              id: `missed-start:${id}`,
              kind: 'missed-start' as const,
              detail: `Missed ${missedCount === 1 ? 'a scheduled start' : `${missedCount} scheduled starts`}, ${relativeTime(missedAt).toLowerCase()}`,
              start
            }]
          : [])
      ]
    })
  } catch {
    // The tasks of the same project are read too, and their failure is shown.
    return []
  }
}

async function loadProjectAttention(project: Project): Promise<ProjectAttentionResult> {
  const [queued, githubItems, paused, starts] = await Promise.all([
    loadQueuedRunItems(project),
    loadGithubItems(project),
    loadPausedRunItems(project),
    loadStartItems(project)
  ])
  return {
    items: [...queued.items, ...githubItems, ...paused.items, ...starts],
    activity: queued.failed ? undefined : {
      // A paused run keeps the status 'running', but it is waiting for the person.
      running: queued.runningRunIds.filter((id) => !paused.pausedRunIds.includes(id)).length,
      queued: queued.queued,
      lastActiveAt: queued.lastActiveAt
    },
    taskFetchFailed: queued.failed || paused.failed
  }
}

export const useHubStore = create<HubState>((set) => ({
  items: [],
  activity: {},
  loading: false,
  failedProjectNames: [],
  taskProjectId: null,

  setTaskProjectId: (projectId) => set({ taskProjectId: projectId }),

  dismissFailedRun: (item) => {
    if (item.runId === undefined) return
    try {
      dismissRun(item.runId)
    } catch {
      // It comes back at the next launch.
    }
    set((state) => ({ items: state.items.filter((i) => i.id !== item.id) }))
  },

  refresh: async (projects) => {
    if (projects.length === 0) {
      set({ items: [], activity: {}, failedProjectNames: [], loading: false })
      return
    }

    set({ loading: true })
    const results = await Promise.allSettled(projects.map(loadProjectAttention))

    const items: AttentionItem[] = []
    const activity: Record<string, ProjectActivity> = {}
    const failedProjectNames: string[] = []
    results.forEach((result, i) => {
      if (result.status === 'fulfilled') {
        items.push(...result.value.items)
        if (result.value.activity !== undefined) activity[projects[i].id] = result.value.activity
        if (result.value.taskFetchFailed) failedProjectNames.push(projects[i].name)
      } else {
        failedProjectNames.push(projects[i].name)
      }
    })

    // Most urgent first, across projects.
    items.sort((a, b) => KIND_PRIORITY[a.kind] - KIND_PRIORITY[b.kind] || a.projectName.localeCompare(b.projectName))

    set({ items, activity, failedProjectNames, loading: false })
  }
}))
