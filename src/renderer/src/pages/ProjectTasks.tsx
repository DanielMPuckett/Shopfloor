import * as React from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useAppStore } from '@stores/appStore'
import type { Task, Run } from '@shared/ipc-types'
import { TaskList } from '@components/TaskList'
import { TaskSubmitForm } from '@components/TaskSubmitForm'
import { GithubIssuePicker } from '@components/GithubIssuePicker'
import { MissionHUD } from '@components/MissionHUD'
import { RunBranchBar, StopRunBar } from '@components/RunNotices'
import { shortPath } from '@renderer/lib/utils'
import { RunError } from '@components/RunError'
import { RunAgainBar } from '@components/RunAgainBar'
import { IPC_CHANNELS } from '@shared/ipc-types'
import type { GithubIssueSummary } from '@shared/ipc-types'

const POLL_INTERVAL_MS = 2000

export function ProjectTasks(): React.JSX.Element {
  const { id: projectId } = useParams<{ id: string }>()
  const [searchParams] = useSearchParams()
  const projects = useAppStore((s) => s.projects)
  const project = projects.find((p) => p.id === projectId)

  const [tasks, setTasks] = React.useState<Task[]>([])
  const [runs, setRuns] = React.useState<Record<string, Run | null>>({})
  const [pausedRunIds, setPausedRunIds] = React.useState<ReadonlySet<string>>(new Set())
  const [selectedTaskId, setSelectedTaskId] = React.useState<string | null>(null)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [issuePrefill, setIssuePrefill] = React.useState<{
    title: string
    description: string
    sourceIssueNumber: number
    sourceIssueUrl: string
  } | null>(null)

  // Fetch tasks on mount / projectId change
  React.useEffect(() => {
    if (projectId === undefined) return

    setTasks([])
    setRuns({})
    setSelectedTaskId(null)
    setLoadError(null)

    window.shopfloor.tasks
      .list(projectId)
      .then((fetched) => {
        setTasks(fetched)
        // Polling covers only unfinished tasks. The list shows each task's pipeline, also for the others.
        void Promise.all(
          fetched.map(async (t) => [t.id, await window.shopfloor.runs.get(t.id).catch(() => null)] as const)
        ).then((found) => setRuns((prev) => ({ ...Object.fromEntries(found), ...prev })))
        // M3-07: Hub deep-links here via `?taskId=<id>` ("link each item
        // straight to the thing that needs the developer"). Read once, from
        // the initial list load only — deliberately excluded from this
        // effect's deps so the URL's query string never fights a later,
        // user-driven selection change.
        const deepLinkTaskId = searchParams.get('taskId')
        if (deepLinkTaskId != null && fetched.some((t) => t.id === deepLinkTaskId)) {
          setSelectedTaskId(deepLinkTaskId)
        }
      })
      .catch((err: unknown) => {
        setLoadError(err instanceof Error ? err.message : 'Failed to load tasks')
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  // A paused run still reads as running, so the pauses are read with the runs.
  React.useEffect(() => {
    if (projectId === undefined || project === undefined) return
    const path = project.path
    let cancelled = false
    const read = (): void => {
      window.shopfloor.runs
        .getActivePauses(projectId, path)
        .then((pauses) => {
          if (!cancelled) setPausedRunIds(new Set(pauses.map((p) => p.runId)))
        })
        .catch(() => {
          // The next poll reads them again.
        })
    }
    read()
    const timer = setInterval(read, POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [projectId, project])

  // Poll run status for active/selected task
  React.useEffect(() => {
    const activeTasks = tasks.filter(
      (t) => t.status === 'running' || t.status === 'pending'
    )
    if (activeTasks.length === 0) return

    const timer = setInterval(() => {
      Promise.all(
        activeTasks.map(async (t) => {
          try {
            const run = await window.shopfloor.runs.get(t.id)
            return { taskId: t.id, run }
          } catch {
            return { taskId: t.id, run: null }
          }
        })
      ).then((results) => {
        setRuns((prev) => {
          const next = { ...prev }
          for (const { taskId, run } of results) {
            next[taskId] = run
          }
          return next
        })

        // Update task statuses from run results. A run's own status can be
        // 'queued' (M3-02, over the project's run-limit) — Task.status has
        // no such state (a queued run just hasn't started from the task's
        // point of view yet), so it maps onto 'pending' here rather than
        // widening Task.status to a run-only concept.
        setTasks((prev) =>
          prev.map((t) => {
            const result = results.find((r) => r.taskId === t.id)
            if (result?.run == null) return t
            const taskStatus = result.run.status === 'queued' ? 'pending' : result.run.status
            if (taskStatus !== t.status) {
              return { ...t, status: taskStatus }
            }
            return t
          })
        )
      }).catch(() => {
        // Polling error — ignore silently, will retry
      })
    }, POLL_INTERVAL_MS)

    return () => clearInterval(timer)
  }, [tasks])

  // Polling only covers unfinished tasks, so a finished one's run is loaded
  // when it is selected.
  React.useEffect(() => {
    if (selectedTaskId === null) return
    let cancelled = false
    window.shopfloor.runs
      .get(selectedTaskId)
      .then((run) => {
        if (!cancelled) setRuns((prev) => ({ ...prev, [selectedTaskId]: run }))
      })
      .catch(() => {
        // Polling retries for unfinished tasks
      })
    return () => {
      cancelled = true
    }
  }, [selectedTaskId])

  // A run is marked successful before its work is saved, and polling stops
  // there, so it is read again once everything is done.
  React.useEffect(() => {
    return window.electron.ipcRenderer.on(IPC_CHANNELS.RUN_COMPLETED, (_e: unknown, payload: unknown) => {
      const { runId } = payload as { runId: string }
      const taskId = Object.keys(runs).find((id) => runs[id]?.id === runId)
      if (taskId == null) return
      window.shopfloor.runs
        .get(taskId)
        .then((run) => setRuns((prev) => ({ ...prev, [taskId]: run })))
        .catch(() => {
          // The run's status is already shown; only the branch note is missing
        })
    })
  }, [runs])

  // When a new task is created, add it to the list and select it
  function handleTaskCreated(taskId: string): void {
    if (projectId === undefined) return
    window.shopfloor.tasks
      .list(projectId)
      .then((fetched) => {
        setTasks(fetched)
        setSelectedTaskId(taskId)
      })
      .catch(() => {
        // Keep existing task list on error
      })
  }

  function handleRunAgain(taskId: string): void {
    window.shopfloor.runs
      .get(taskId)
      .then((run) => {
        if (run == null) return
        setRuns((prev) => ({ ...prev, [taskId]: run }))
        // Polling picks the task up from here.
        setTasks((prev) =>
          prev.map((t) => (t.id === taskId ? { ...t, status: run.status === 'queued' ? 'pending' : run.status } : t))
        )
      })
      .catch(() => {
        // The run has started; the page shows it the next time it is opened.
      })
  }

  // Active run for the selected task
  const selectedRun = selectedTaskId !== null ? (runs[selectedTaskId] ?? null) : null
  const activeRunId = selectedRun !== null ? selectedRun.id : null

  if (projectId === undefined || project === undefined) {
    return (
      <div
        style={{
          display: 'flex',
          height: '100%',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--color-text-muted)'
        }}
      >
        Project not found
      </div>
    )
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        backgroundColor: 'var(--color-bg)'
      }}
    >
      {/* Page header */}
      <header
        style={{
          padding: '1rem 1.5rem',
          borderBottom: '1px solid var(--color-border)',
          flexShrink: 0,
          backgroundColor: 'var(--color-bg)'
        }}
      >
        <h1
          style={{
            fontSize: 'var(--text-lg)',
            fontWeight: 600,
            color: 'var(--color-text)',
            margin: 0
          }}
        >
          {project.name}
        </h1>
        <p
          style={{
            fontSize: 'var(--text-xs)',
            color: 'var(--color-text-muted)',
            marginTop: '0.125rem',
            fontFamily: 'var(--font-mono)'
          }}
        >
          <span title={project.path}>{shortPath(project.path)}</span>
        </p>
      </header>

      {/* Main content area */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        {/* Left column — Task list + form (1/3) */}
        <div
          style={{
            width: '33.333%',
            minWidth: '280px',
            maxWidth: '420px',
            display: 'flex',
            flexDirection: 'column',
            borderRight: '1px solid var(--color-border)',
            overflowY: 'auto',
            position: 'relative',
            backgroundColor: 'var(--color-bg)'
          }}
        >
          {/* Column header */}
          <div
            style={{
              padding: '0.75rem 1rem',
              borderBottom: '1px solid var(--color-border)',
              fontSize: 'var(--text-xs)',
              fontWeight: 600,
              color: 'var(--color-text-muted)',
              flexShrink: 0
            }}
          >
            Tasks
            {tasks.length > 0 && (
              <span
                style={{
                  marginLeft: '0.5rem',
                  fontWeight: 400,
                  color: 'var(--color-text-muted)'
                }}
              >
                ({tasks.length})
              </span>
            )}
          </div>

          {/* Load error */}
          {loadError !== null && (
            <div
              role="alert"
              style={{
                padding: '0.75rem 1rem',
                fontSize: 'var(--text-xs)',
                color: 'var(--color-error)',
                backgroundColor: 'color-mix(in srgb, var(--color-error) 10%, transparent)',
                borderBottom: '1px solid color-mix(in srgb, var(--color-error) 25%, transparent)'
              }}
            >
              {loadError}
            </div>
          )}

          {/* Task list */}
          <TaskList
            tasks={tasks}
            selectedTaskId={selectedTaskId}
            runs={runs}
            pausedRunIds={pausedRunIds}
            onTaskSelect={setSelectedTaskId}
          />

          {/* Import from GitHub issue */}
          <div style={{ padding: '0.75rem 1rem 0', display: 'flex', justifyContent: 'flex-end', flexShrink: 0 }}>
            <GithubIssuePicker
              projectPath={project.path}
              onIssueSelected={(issue: GithubIssueSummary): void => {
                setIssuePrefill({
                  title: issue.title,
                  description: issue.body ?? '',
                  sourceIssueNumber: issue.number,
                  sourceIssueUrl: issue.url
                })
              }}
            />
          </div>

          {/* Submit form */}
          <TaskSubmitForm
            projectId={projectId}
            projectPath={project.path}
            onTaskCreated={handleTaskCreated}
            prefill={issuePrefill}
          />
        </div>

        {/* Right column — Run output (2/3) */}
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            backgroundColor: 'var(--color-bg-subtle)'
          }}
        >
          {selectedRun != null && ['queued', 'pending', 'running'].includes(selectedRun.status) && (
            <StopRunBar key={selectedRun.id} run={selectedRun} projectPath={project.path} />
          )}
          {selectedRun != null && ['success', 'failed'].includes(selectedRun.status) && (
            <RunAgainBar
              key={`again-${selectedRun.id}`}
              run={selectedRun}
              projectId={projectId}
              projectPath={project.path}
              onStarted={() => handleRunAgain(selectedRun.taskId)}
            />
          )}
          {selectedRun?.noChanges === true && (
            <p
              role="status"
              data-testid="run-no-changes"
              style={{
                padding: '10px 16px',
                fontSize: 'var(--text-xs)',
                color: 'var(--color-text)',
                backgroundColor: 'color-mix(in srgb, var(--color-warning) 12%, transparent)',
                borderBottom: '1px solid color-mix(in srgb, var(--color-warning) 30%, transparent)'
              }}
            >
              Every step ran, but no file in the project changed, so no branch was made. If you expected changes, read
              the agent&apos;s output below to see why.
            </p>
          )}
          {selectedRun?.error != null && (
            <RunError
              data-testid="run-error"
              error={selectedRun.error}
              stopped={selectedRun.stopped}
              className="border-b border-border px-4 py-2.5"
            />
          )}
          {selectedRun?.branchName != null && (
            <RunBranchBar
              key={`branch-${selectedRun.id}`}
              run={selectedRun}
              projectPath={project.path}
              onDeleted={() => setRuns((prev) => ({ ...prev, [selectedRun.taskId]: { ...selectedRun, branchName: null } }))}
            />
          )}
          <MissionHUD
            runId={activeRunId}
            projectPath={project.path}
            projectId={projectId}
            pipelineName={selectedRun?.pipelineName ?? ''}
            noChanges={selectedRun?.noChanges === true}
            queued={selectedRun?.status === 'queued'}
            taskTitle={selectedTaskId !== null ? (tasks.find((t) => t.id === selectedTaskId)?.title ?? 'Run') : 'Run'}
          />
        </div>
      </div>
    </div>
  )
}
