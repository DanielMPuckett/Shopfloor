import { describe, it, expect } from 'vitest'
import { hasAnyOverride, computeTotalOverrideCount } from '../grade-history-overrides'
import type { DimensionGradeHistory } from '@shared/ipc-types'

// Post-milestone-5 rule-override display ticket, AC #3 ("counted in
// scores"). This repo's vitest setup has no RTL/jsdom (see
// assistantGate.test.ts's own note), so these tests exercise the pure
// override-count logic `GradeHistory.tsx`'s DimensionCard/page-level summary
// are built on, directly — proving the count actually changes between runs
// with different override counts, per the ticket's own QA notes, not just
// that a number renders once.

describe('hasAnyOverride', () => {
  it('is false when no point has an override', () => {
    expect(
      hasAnyOverride([
        { runId: 'run-1', grade: 'A', createdAt: 1 },
        { runId: 'run-2', grade: 'B', createdAt: 2, overrideCount: 0 }
      ])
    ).toBe(false)
  })

  it('is true when any point has a non-zero override count', () => {
    expect(
      hasAnyOverride([
        { runId: 'run-1', grade: 'A', createdAt: 1, overrideCount: 0 },
        { runId: 'run-2', grade: 'B', createdAt: 2, overrideCount: 2 }
      ])
    ).toBe(true)
  })
})

describe('computeTotalOverrideCount', () => {
  it('sums override counts across dimensions, deduped by runId', () => {
    // run-1 appears in both dimensions with the same overrideCount (as the
    // real GRADING_GET_HISTORY handler would enrich it) — summing naively
    // across every point would double-count run-1's 2 overrides.
    const history: DimensionGradeHistory[] = [
      {
        dimension: 'spec_adherence',
        points: [
          { runId: 'run-1', grade: 'B', createdAt: 1, overrideCount: 2 },
          { runId: 'run-2', grade: 'A', createdAt: 2, overrideCount: 0 }
        ]
      },
      {
        dimension: 'code_quality',
        points: [
          { runId: 'run-1', grade: 'A', createdAt: 1, overrideCount: 2 },
          { runId: 'run-2', grade: 'A', createdAt: 2, overrideCount: 0 }
        ]
      }
    ]

    expect(computeTotalOverrideCount(history)).toBe(2)
  })

  it('changes when a run with a different override count is added', () => {
    const base: DimensionGradeHistory[] = [
      {
        dimension: 'spec_adherence',
        points: [{ runId: 'run-1', grade: 'B', createdAt: 1, overrideCount: 1 }]
      }
    ]
    const withMoreOverrides: DimensionGradeHistory[] = [
      {
        dimension: 'spec_adherence',
        points: [
          { runId: 'run-1', grade: 'B', createdAt: 1, overrideCount: 1 },
          { runId: 'run-2', grade: 'C', createdAt: 2, overrideCount: 3 }
        ]
      }
    ]

    expect(computeTotalOverrideCount(base)).toBe(1)
    expect(computeTotalOverrideCount(withMoreOverrides)).toBe(4)
  })

  it('is 0 when no point has overrideCount set at all', () => {
    const history: DimensionGradeHistory[] = [
      { dimension: 'spec_adherence', points: [{ runId: 'run-1', grade: 'A', createdAt: 1 }] }
    ]
    expect(computeTotalOverrideCount(history)).toBe(0)
  })
})
