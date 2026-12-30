import type Database from 'better-sqlite3'
import type { OnGithub, TaskRun } from '../../shared/board'
import { getRunMerge, recordRunMerge } from '../game/held-after-merge'
import { getIssueState, getPullRequestOfBranch, type GithubState } from '../integrations/github'

/** Every run of a task, the newest first. */
export function runsOfTask(db: Database.Database, taskId: string): TaskRun[] {
  return db.prepare(`
    SELECT r.id, r.pipeline_name AS pipeline, r.started_at AS startedAt, r.completed_at AS completedAt, r.branch_name AS branch,
      CASE
        WHEN r.status = 'success' THEN 'done'
        WHEN r.status = 'failed' THEN CASE WHEN r.stopped = 1 THEN 'stopped' ELSE 'failed' END
        WHEN EXISTS (SELECT 1 FROM run_pauses p WHERE p.run_id = r.id AND p.resolved_at IS NULL) THEN 'needs-you'
        WHEN r.status = 'running' THEN 'running'
        ELSE 'waiting'
      END AS state
    FROM runs r WHERE r.task_id = ? ORDER BY r.rowid DESC`).all(taskId) as TaskRun[]
}

const repoIn = (url: string | null): string | null => /^https:\/\/github\.com\/([^/]+\/[^/]+)\//.exec(url ?? '')?.[1] ?? null

/**
 * The pull requests of a task's runs, and the issue it came from, as GitHub has them now.
 * One that was merged on GitHub itself is written down, so the task moves on too.
 */
export async function taskOnGithub(db: Database.Database, taskId: string): Promise<OnGithub[]> {
  const runs = db.prepare('SELECT id, branch_name AS branch, branch_url AS url FROM runs WHERE task_id = ? AND branch_name IS NOT NULL ORDER BY rowid DESC').all(taskId) as Array<{ id: string; branch: string; url: string | null }>
  const task = db.prepare('SELECT source_issue_number AS number, source_issue_url AS url FROM tasks WHERE id = ?').get(taskId) as { number: number | null; url: string | null } | undefined

  const found: OnGithub[] = []
  const add = (kind: OnGithub['kind'], { number, title, url, state }: GithubState): void => {
    if (!found.some((f) => f.url === url)) found.push({ kind, number, title, url, state })
  }
  for (const { id, branch, url } of runs) {
    const repo = repoIn(url)
    const pull = repo != null ? await getPullRequestOfBranch(repo, branch) : null
    if (pull == null) continue
    add('pull', pull)
    if (pull.merged != null && getRunMerge(db, id) == null) recordRunMerge(db, id, pull.merged.sha, pull.merged.at)
  }
  const repo = repoIn(task?.url ?? null)
  if (repo != null && task?.number != null) add('issue', await getIssueState(repo, task.number))
  return found
}
