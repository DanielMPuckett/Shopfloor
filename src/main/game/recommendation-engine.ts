import type Database from 'better-sqlite3'
import type { WaveStep } from '../../shared/ipc-types'
import type { Pipeline, InvokeModelStep } from '../../shared/pipeline-types'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type SuggestionType = 'model_swap' | 'output_caching' | 'context_window'

export interface Recommendation {
  stepName: string
  suggestionType: SuggestionType
  title: string
  description: string
  actionPayload: Record<string, unknown>
}

export interface RecommendationRow {
  id: string
  project_id: string
  step_name: string
  suggestion_type: string
  suggestion_json: string
  seen: number
  dismissed_at: number | null
  created_at: number
}

export interface StoredRecommendation {
  id: string
  projectId: string
  stepName: string
  suggestionType: SuggestionType
  title: string
  description: string
  actionPayload: Record<string, unknown>
  seen: boolean
  dismissedAt: number | null
  createdAt: number
}

// ---------------------------------------------------------------------------
// Tier lists for model_swap
// ---------------------------------------------------------------------------

const TOP_TIER_PATTERNS = [
  'claude-opus',
  'gpt-4o',
  'gpt-4',
]

const CHEAPER_ALTERNATIVES: Record<string, string> = {
  'claude-opus': 'claude-sonnet',
  'gpt-4o': 'gpt-4o-mini',
  'gpt-4': 'gpt-3.5-turbo',
}

function getTopTierMatch(modelId: string): string | null {
  // modelId may be "anthropic/claude-opus-5-6" or "claude-opus-5-6"
  const bare = modelId.includes('/') ? modelId.split('/')[1] : modelId
  for (const pattern of TOP_TIER_PATTERNS) {
    if (bare.startsWith(pattern)) return pattern
  }
  return null
}

// ---------------------------------------------------------------------------
// Pure recommendation engine
// ---------------------------------------------------------------------------

/**
 * Analyses wave steps from recent runs and returns optimization recommendations.
 * This function is pure — no DB access, fully testable in isolation.
 *
 * @param waveSteps  Steps from the last N completed runs for this project+pipeline.
 *                   Caller is responsible for fetching and limiting these.
 * @param pipeline   Parsed pipeline config (steps used to find model names).
 */
export function getRecommendations(
  waveSteps: WaveStep[],
  pipeline: Pipeline
): Recommendation[] {
  if (waveSteps.length === 0) return []

  const result: Recommendation[] = []

  // Group steps by step name
  const byStep = new Map<string, WaveStep[]>()
  for (const ws of waveSteps) {
    const group = byStep.get(ws.stepName)
    if (group == null) byStep.set(ws.stepName, [ws])
    else group.push(ws)
  }

  for (const pStep of pipeline.steps) {
    if (pStep.type !== 'invoke-model') continue
    const invokeStep = pStep as InvokeModelStep
    const steps = byStep.get(invokeStep.name) ?? []

    // Need at least 3 data points
    if (steps.length < 3) continue

    // --- Rule 1: model_swap ---------------------------------------------------
    const topTierMatch = getTopTierMatch(invokeStep.model ?? '')
    if (topTierMatch != null) {
      const cheaperBare = CHEAPER_ALTERNATIVES[topTierMatch]
      if (cheaperBare != null) {
        const currentModel = invokeStep.model ?? ''
        // Replace the matched pattern in the model string to suggest the cheaper one
        const suggestedModel = currentModel.replace(topTierMatch, cheaperBare)
        result.push({
          stepName: invokeStep.name,
          suggestionType: 'model_swap',
          title: `Switch to a faster model`,
          description: `Step "${invokeStep.name}" has used ${topTierMatch} for ${steps.length}+ waves. Switching to ${cheaperBare} reduces cost with similar quality for most tasks.`,
          actionPayload: { stepName: invokeStep.name, currentModel, suggestedModel },
        })
      }
    }

    // --- Rule 2: output_caching -----------------------------------------------
    const inputTokens = steps.map((s) => s.inputTokens).filter((t): t is number => t != null)
    if (inputTokens.length >= 3) {
      const mean = inputTokens.reduce((a, b) => a + b, 0) / inputTokens.length
      if (mean > 0) {
        const variance =
          inputTokens.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / inputTokens.length
        const cv = Math.sqrt(variance) / mean
        if (cv < 0.05) {
          result.push({
            stepName: invokeStep.name,
            suggestionType: 'output_caching',
            title: 'Enable output caching',
            description: `Input tokens for "${invokeStep.name}" are very consistent (CV ${(cv * 100).toFixed(1)}%), indicating a deterministic prompt. Output caching can reduce latency and cost.`,
            actionPayload: { stepName: invokeStep.name, avgInputTokens: Math.round(mean) },
          })
        }
      }
    }

    // --- Rule 3: context_window -----------------------------------------------
    const outputTokens = steps.map((s) => s.outputTokens).filter((t): t is number => t != null)
    if (outputTokens.length >= 3) {
      const avgOut = outputTokens.reduce((a, b) => a + b, 0) / outputTokens.length
      const ratio = avgOut / 4096
      if (ratio < 0.3) {
        result.push({
          stepName: invokeStep.name,
          suggestionType: 'context_window',
          title: 'Reduce context window',
          description: `Average output for "${invokeStep.name}" is only ${(ratio * 100).toFixed(0)}% of the 4096 token default. A smaller context window speeds up responses.`,
          actionPayload: { stepName: invokeStep.name, avgOutputRatio: ratio },
        })
      }
    }
  }

  return result
}

// ---------------------------------------------------------------------------
// DB helpers (non-pure, co-located for convenience)
// ---------------------------------------------------------------------------

function rowToStored(row: RecommendationRow): StoredRecommendation {
  const payload = JSON.parse(row.suggestion_json) as {
    title: string
    description: string
    actionPayload: Record<string, unknown>
  }
  return {
    id: row.id,
    projectId: row.project_id,
    stepName: row.step_name,
    suggestionType: row.suggestion_type as SuggestionType,
    title: payload.title,
    description: payload.description,
    actionPayload: payload.actionPayload,
    seen: row.seen === 1,
    dismissedAt: row.dismissed_at,
    createdAt: row.created_at,
  }
}

/** What clearly changed in the facts behind a suggestion, in words for the person, or null. */
function whatChanged(before: Recommendation['actionPayload'], rec: Recommendation): string | null {
  const now = rec.actionPayload
  if (rec.suggestionType === 'model_swap') {
    return before.currentModel === now.currentModel ? null : `the model changed from ${String(before.currentModel)} to ${String(now.currentModel)}`
  }
  // Averages move a little with every run, so only a big step counts.
  const doubledOrHalved = (a: unknown, b: unknown): boolean => {
    const [low, high] = [Number(a), Number(b)].sort((x, y) => x - y)
    return high > 0 && high >= low * 2
  }
  if (rec.suggestionType === 'output_caching') {
    const [a, b] = [before.avgInputTokens, now.avgInputTokens]
    return doubledOrHalved(a, b) ? `the average input went from ${String(a)} to ${String(b)} tokens` : null
  }
  const [a, b] = [before.avgOutputRatio, now.avgOutputRatio]
  const percent = (ratio: unknown): string => `${(Number(ratio) * 100).toFixed(1)}%`
  return doubledOrHalved(a, b) ? `the average output went from ${percent(a)} to ${percent(b)} of the default` : null
}

/** Stores a suggestion, unless it is already open or was dismissed and its facts are still about the same. Returns whether it did. */
export function insertRecommendationIfNew(
  db: Database.Database,
  projectId: string,
  rec: Recommendation
): boolean {
  const latest = db
    .prepare(
      `SELECT * FROM recommendations
       WHERE project_id = ? AND step_name = ? AND suggestion_type = ?
       ORDER BY dismissed_at IS NULL DESC, dismissed_at DESC, rowid DESC LIMIT 1`
    )
    .get(projectId, rec.stepName, rec.suggestionType) as RecommendationRow | undefined
  let description = rec.description
  if (latest != null) {
    const { dismissedAt, actionPayload } = rowToStored(latest)
    const change = dismissedAt != null ? whatChanged(actionPayload, rec) : null
    if (change == null) return false
    description = `You dismissed this before. Since then, ${change}. ${description}`
  }

  const id = crypto.randomUUID()
  db.prepare(
    `INSERT INTO recommendations (id, project_id, step_name, suggestion_type, suggestion_json, seen, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`
  ).run(
    id,
    projectId,
    rec.stepName,
    rec.suggestionType,
    JSON.stringify({ title: rec.title, description, actionPayload: rec.actionPayload }),
    Date.now()
  )
  return true
}

export function listRecommendations(
  db: Database.Database,
  projectId: string,
  stepName?: string
): StoredRecommendation[] {
  const rows = stepName != null
    ? (db
        .prepare(
          `SELECT * FROM recommendations WHERE project_id = ? AND step_name = ? AND dismissed_at IS NULL ORDER BY created_at DESC`
        )
        .all(projectId, stepName) as RecommendationRow[])
    : (db
        .prepare(
          `SELECT * FROM recommendations WHERE project_id = ? AND dismissed_at IS NULL ORDER BY created_at DESC`
        )
        .all(projectId) as RecommendationRow[])
  return rows.map(rowToStored)
}

export function dismissRecommendation(db: Database.Database, id: string): void {
  db.prepare(`UPDATE recommendations SET dismissed_at = ? WHERE id = ?`).run(Date.now(), id)
}

export function markRecommendationSeen(db: Database.Database, id: string): void {
  db.prepare(`UPDATE recommendations SET seen = 1 WHERE id = ?`).run(id)
}
