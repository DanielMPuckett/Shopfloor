import type { DimensionGradeHistory } from '@shared/ipc-types'

// Post-milestone-5 rule-override display ticket, AC #3 ("counted in
// scores"). Pure helpers behind GradeHistory.tsx's override indicator +
// page-level summary line — kept in their own plain .ts module (rather than
// defined inline in the .tsx page) so they can be unit-tested directly.
// This repo's vitest setup has no RTL/jsdom (see assistantGate.test.ts's
// own note), so testing the component itself isn't an option here.

// True when any point in a dimension's history has a recorded override —
// drives the small indicator next to that dimension's sparkline.
export function hasAnyOverride(points: DimensionGradeHistory['points']): boolean {
  return points.some((p) => (p.overrideCount ?? 0) > 0)
}

// Page-level total, deduped by runId: the same run appears once per
// dimension in `history`, so summing `overrideCount` across every point
// would double (or N-times-) count a run's overrides across N dimensions.
export function computeTotalOverrideCount(history: DimensionGradeHistory[]): number {
  const countByRunId = new Map<string, number>()
  for (const h of history) {
    for (const p of h.points) {
      countByRunId.set(p.runId, p.overrideCount ?? 0)
    }
  }
  return Array.from(countByRunId.values()).reduce((sum, n) => sum + n, 0)
}
