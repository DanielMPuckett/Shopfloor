import { describe, it, expect } from 'vitest'
import { getDatabase } from '../db/database'
import {
  calculateHp,
  clusterFindings,
  syncBossesForProject,
  getActiveBosses,
  getAllBosses,
  getTotalBossXp
} from '../game/boss-fight-service'
import type { StaticAnalysisFinding } from '../game/tech-debt/static-analysis'

function finding(overrides: Partial<StaticAnalysisFinding>): StaticAnalysisFinding {
  return { file: 'src/a.ts', line: 1, severity: 'error', rule: 'no-unused-vars', message: 'unused', ...overrides }
}

describe('calculateHp', () => {
  it('scales with severity and finding count', () => {
    expect(calculateHp('error', 1)).toBe(100)
    expect(calculateHp('warning', 1)).toBe(50)
    expect(calculateHp('error', 3)).toBe(300)
  })
})

describe('clusterFindings', () => {
  it('groups findings by (file, rule) regardless of input order', () => {
    const findings = [
      finding({ file: 'src/a.ts', rule: 'no-unused-vars', line: 10 }),
      finding({ file: 'src/b.ts', rule: 'no-console', line: 5, severity: 'warning' }),
      finding({ file: 'src/a.ts', rule: 'no-unused-vars', line: 20 })
    ]

    const clusters = clusterFindings(findings)

    expect(clusters).toHaveLength(2)
    const aCluster = clusters.find((c) => c.findingKey === 'src/a.ts::no-unused-vars')
    expect(aCluster).toMatchObject({ file: 'src/a.ts', rule: 'no-unused-vars', findingCount: 2, severity: 'error', hp: 200 })
    const bCluster = clusters.find((c) => c.findingKey === 'src/b.ts::no-console')
    expect(bCluster).toMatchObject({ findingCount: 1, severity: 'warning', hp: 50 })
  })

  it('is deterministic regardless of input ordering', () => {
    const a = finding({ file: 'src/a.ts', rule: 'x' })
    const b = finding({ file: 'src/b.ts', rule: 'y' })
    expect(clusterFindings([a, b])).toEqual(clusterFindings([b, a]))
  })

  it('escalates a mixed-severity cluster to error', () => {
    const findings = [
      finding({ file: 'src/a.ts', rule: 'r', severity: 'warning' }),
      finding({ file: 'src/a.ts', rule: 'r', severity: 'error' })
    ]
    expect(clusterFindings(findings)[0].severity).toBe('error')
  })

  it('returns an empty array for no findings', () => {
    expect(clusterFindings([])).toEqual([])
  })
})

describe('syncBossesForProject', () => {
  function makeDbs() {
    const db = getDatabase(':memory:', 'project')
    const globalDb = getDatabase(':memory:', 'global')
    return { db, globalDb }
  }

  it('spawns a new boss for a new finding cluster', () => {
    const { db, globalDb } = makeDbs()
    const { spawned, defeated } = syncBossesForProject(db, globalDb, 'proj-1', [
      finding({ file: 'src/a.ts', rule: 'no-unused-vars' })
    ])

    expect(defeated).toHaveLength(0)
    expect(spawned).toHaveLength(1)
    expect(spawned[0]).toMatchObject({ file: 'src/a.ts', rule: 'no-unused-vars', status: 'active', maxHp: 100, currentHp: 100 })
    expect(getActiveBosses(db)).toHaveLength(1)
  })

  it('leaves an unchanged boss untouched across syncs', () => {
    const { db, globalDb } = makeDbs()
    const findings = [finding({ file: 'src/a.ts', rule: 'no-unused-vars' })]
    syncBossesForProject(db, globalDb, 'proj-1', findings)
    const before = getActiveBosses(db)[0]

    const { spawned, defeated } = syncBossesForProject(db, globalDb, 'proj-1', findings)

    expect(spawned).toHaveLength(0)
    expect(defeated).toHaveLength(0)
    expect(getActiveBosses(db)[0]).toEqual(before)
  })

  it('defeats a boss whose finding resolved, and awards XP', () => {
    const { db, globalDb } = makeDbs()
    const findings = [finding({ file: 'src/a.ts', rule: 'no-unused-vars' })]
    syncBossesForProject(db, globalDb, 'proj-1', findings)

    const { spawned, defeated } = syncBossesForProject(db, globalDb, 'proj-1', [])

    expect(spawned).toHaveLength(0)
    expect(defeated).toHaveLength(1)
    expect(defeated[0].status).toBe('defeated')
    expect(defeated[0].defeatedAt).not.toBeNull()
    expect(getActiveBosses(db)).toHaveLength(0)
    expect(getAllBosses(db)).toHaveLength(1)
    expect(getTotalBossXp(globalDb)).toBe(100)
  })

  it('does not double-award XP for a boss already defeated', () => {
    const { db, globalDb } = makeDbs()
    const findings = [finding({ file: 'src/a.ts', rule: 'no-unused-vars' })]
    syncBossesForProject(db, globalDb, 'proj-1', findings)
    syncBossesForProject(db, globalDb, 'proj-1', [])
    syncBossesForProject(db, globalDb, 'proj-1', [])

    expect(getTotalBossXp(globalDb)).toBe(100)
  })

  it('handles new, unchanged, and resolved findings in the same sync', () => {
    const { db, globalDb } = makeDbs()
    syncBossesForProject(db, globalDb, 'proj-1', [
      finding({ file: 'src/a.ts', rule: 'stays' }),
      finding({ file: 'src/b.ts', rule: 'resolved' })
    ])

    const { spawned, defeated } = syncBossesForProject(db, globalDb, 'proj-1', [
      finding({ file: 'src/a.ts', rule: 'stays' }),
      finding({ file: 'src/c.ts', rule: 'new' })
    ])

    expect(spawned.map((b) => b.findingKey)).toEqual(['src/c.ts::new'])
    expect(defeated.map((b) => b.findingKey)).toEqual(['src/b.ts::resolved'])
    expect(getActiveBosses(db).map((b) => b.findingKey).sort()).toEqual(['src/a.ts::stays', 'src/c.ts::new'])
  })
})
