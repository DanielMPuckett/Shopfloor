import * as React from 'react'
import { useAppStore } from '@stores/appStore'
import type { Project, Quest, QuestStatus } from '@shared/ipc-types'
import { SwimlaneColumn } from '@components/quest-board/QuestBoardPrimitives'

// ---------------------------------------------------------------------------
// CrossProjectBoard — M3-08. App-wide view of quests/tasks across every
// registered project, not just the one currently open.
//
// Data fetching: the existing quests:list IPC is scoped to a single
// project's own SQLite file (getProjectDb(projectPath) in handlers.ts — each
// project has its own on-disk DB, there's no shared cross-project table to
// query in one call). Rather than add a new main-process aggregation
// channel, this page fans out N parallel calls to the existing
// window.shopfloor.quests.list(projectPath, projectId) — one per registered
// project — and merges the results in the renderer. Tradeoff: N is the
// count of registered projects, expected to be small (a handful, not
// hundreds), so the extra round-trips are cheap and this avoids growing the
// IPC surface / touching handlers.ts, ipc-types.ts or preload for a
// read-only aggregation view. If project counts ever grow large enough for
// this to matter, a dedicated main-process aggregation channel that opens
// each project DB in one handler call would be the next step.
//
// Card/column rendering is reused from QuestBoardPrimitives.tsx (extracted
// from QuestBoard.tsx in this same ticket) rather than duplicated. No
// drag-and-drop here: moving a quest between projects' separate per-project
// databases isn't a supported operation, so columns render in
// `interactive={false}` (read-only + move/delete buttons, no drag handle).
// ---------------------------------------------------------------------------

interface LoadedQuest {
  quest: Quest
  project: Project
}

const STATUSES: QuestStatus[] = ['backlog', 'active', 'cleared']

export function CrossProjectBoard(): React.JSX.Element {
  const projects = useAppStore((s) => s.projects)

  const [loaded, setLoaded] = React.useState<LoadedQuest[]>([])
  const [failedProjects, setFailedProjects] = React.useState<Project[]>([])
  const [projectFilter, setProjectFilter] = React.useState<string>('all')
  const [loading, setLoading] = React.useState(false)

  const refresh = React.useCallback(async (): Promise<void> => {
    if (projects.length === 0) {
      setLoaded([])
      setFailedProjects([])
      return
    }
    setLoading(true)
    try {
      const results = await Promise.allSettled(
        projects.map(async (project) => ({
          project,
          quests: await window.shopfloor.quests.list(project.path, project.id)
        }))
      )

      const next: LoadedQuest[] = []
      const failed: Project[] = []
      results.forEach((result, i) => {
        if (result.status === 'fulfilled') {
          for (const quest of result.value.quests) {
            next.push({ quest, project: result.value.project })
          }
        } else {
          failed.push(projects[i])
        }
      })
      setLoaded(next)
      setFailedProjects(failed)
    } finally {
      setLoading(false)
    }
  }, [projects])

  React.useEffect(() => {
    void refresh()
  }, [refresh])

  const visible = React.useMemo(
    () => (projectFilter === 'all' ? loaded : loaded.filter((l) => l.project.id === projectFilter)),
    [loaded, projectFilter]
  )

  const questsByStatus = React.useMemo(() => {
    const map: Record<QuestStatus, Quest[]> = { backlog: [], active: [], cleared: [] }
    for (const { quest } of visible) map[quest.status].push(quest)
    return map
  }, [visible])

  const projectLabelByQuestId = React.useMemo(() => {
    const map = new Map<string, string>()
    for (const { quest, project } of visible) map.set(quest.id, project.name)
    return map
  }, [visible])

  const projectPathByQuestId = React.useMemo(() => {
    const map = new Map<string, string>()
    for (const { quest, project } of loaded) map.set(quest.id, project.path)
    return map
  }, [loaded])

  async function handleMove(questId: string, status: QuestStatus): Promise<void> {
    const projectPath = projectPathByQuestId.get(questId)
    if (!projectPath) return
    await window.shopfloor.quests.update(projectPath, questId, { status })
    await refresh()
  }

  async function handleDelete(questId: string): Promise<void> {
    if (!window.confirm('Delete this item? This cannot be undone.')) return
    const projectPath = projectPathByQuestId.get(questId)
    if (!projectPath) return
    await window.shopfloor.quests.delete(projectPath, questId)
    await refresh()
  }

  const totalCount = visible.length

  return (
    <div className="flex flex-col h-full bg-bg">
      {/* Page header */}
      <div
        className="px-5 py-3 border-b flex items-center justify-between"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <div>
          <h1 className="text-lg font-bold text-text">Board</h1>
          <p className="text-xs text-text-muted mt-0.5">
            {projects.length} project{projects.length !== 1 ? 's' : ''} · {totalCount} item
            {totalCount !== 1 ? 's' : ''}
          </p>
        </div>
        <select
          aria-label="Show one project"
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          className="text-xs rounded-md px-2.5 py-1.5 outline-none"
          style={{
            background: 'var(--color-bg-raised)',
            border: '1px solid var(--color-border)',
            color: 'var(--color-text)'
          }}
        >
          <option value="all">All projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {/* Partial-failure warning */}
      {failedProjects.length > 0 && (
        <div className="px-5 py-2 text-xs" style={{ color: 'var(--color-warning)' }}>
          Couldn't load items for: {failedProjects.map((p) => p.name).join(', ')}
        </div>
      )}

      {projects.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-text-muted text-sm">
          No projects registered yet.
        </div>
      ) : (
        <div className="flex-1 flex overflow-hidden">
          {STATUSES.map((status) => (
            <SwimlaneColumn
              key={status}
              status={status}
              quests={questsByStatus[status]}
              onMove={handleMove}
              onDelete={handleDelete}
              interactive={false}
              projectLabelFor={(q) => projectLabelByQuestId.get(q.id)}
            />
          ))}
        </div>
      )}

      {loading && loaded.length === 0 && (
        <div className="px-5 py-2 text-xs text-text-faint">Loading…</div>
      )}
    </div>
  )
}
