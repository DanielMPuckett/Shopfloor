import { describe, it, expect } from 'vitest'
import { getDatabase } from '../db/database'
import { getLessonGraph, saveLessonGraph, deleteLessonNode, type LessonGraphNode } from '../courses/lesson-graph-service'

function makeDb() {
  return getDatabase(':memory:', 'global')
}

function makeCourse(db: ReturnType<typeof makeDb>): string {
  const id = crypto.randomUUID()
  const now = Date.now()
  db.prepare(
    `INSERT INTO courses (id, title, description, version_stamp, sandbox_mode, created_at, updated_at)
     VALUES (?, 'Course', NULL, 'v1', 'sandbox', ?, ?)`
  ).run(id, now, now)
  return id
}

function node(overrides: Partial<LessonGraphNode> & { id: string; title: string }): LessonGraphNode {
  return {
    optional: false,
    trackName: null,
    trackColor: null,
    completionKind: 'view',
    joinType: 'and',
    tutorRulesRef: null,
    layoutX: 0,
    layoutY: 0,
    ...overrides
  }
}

describe('saveLessonGraph / getLessonGraph', () => {
  it('constructs and saves a graph with an AND-join, an OR-join, an optional lesson, and a diverging/reconverging branching track', () => {
    const db = makeDb()
    const courseId = makeCourse(db)

    const nodes: LessonGraphNode[] = [
      node({ id: 'welcome', title: 'Welcome', completionKind: 'view' }),
      node({ id: 'beg', title: 'Beginner path', trackName: 'Beginner', trackColor: '#5aa9e6' }),
      node({ id: 'fast', title: 'Fast-track path', trackName: 'Fast-track', trackColor: '#f2b705' }),
      node({ id: 'or-join', title: 'Converge (OR)', joinType: 'or' }),
      node({ id: 'bonus', title: 'Bonus (optional)', optional: true }),
      node({ id: 'and-join', title: 'Converge (AND)', joinType: 'and' })
    ]
    const edges = [
      { fromLessonId: 'welcome', toLessonId: 'beg' },
      { fromLessonId: 'welcome', toLessonId: 'fast' },
      // OR-join: either beg or fast unlocks or-join.
      { fromLessonId: 'beg', toLessonId: 'or-join' },
      { fromLessonId: 'fast', toLessonId: 'or-join' },
      // optional lesson, branching off beg.
      { fromLessonId: 'beg', toLessonId: 'bonus' },
      // AND-join: both or-join and bonus required to unlock and-join.
      { fromLessonId: 'or-join', toLessonId: 'and-join' },
      { fromLessonId: 'bonus', toLessonId: 'and-join' }
    ]

    saveLessonGraph(db, courseId, nodes, edges)

    const graph = getLessonGraph(db, courseId)
    expect(graph.nodes).toHaveLength(6)
    expect(graph.edges).toHaveLength(7)

    const orJoin = graph.nodes.find((n) => n.id === 'or-join')
    const andJoin = graph.nodes.find((n) => n.id === 'and-join')
    const bonus = graph.nodes.find((n) => n.id === 'bonus')
    const beg = graph.nodes.find((n) => n.id === 'beg')

    expect(orJoin?.joinType).toBe('or')
    expect(andJoin?.joinType).toBe('and')
    expect(bonus?.optional).toBe(true)
    expect(beg?.trackName).toBe('Beginner')
    expect(beg?.trackColor).toBe('#5aa9e6')

    db.close()
  })

  it('upserts existing nodes by id (update, not delete+reinsert)', () => {
    const db = makeDb()
    const courseId = makeCourse(db)
    saveLessonGraph(db, courseId, [node({ id: 'a', title: 'A' })], [])

    saveLessonGraph(db, courseId, [node({ id: 'a', title: 'A renamed', optional: true })], [])

    const graph = getLessonGraph(db, courseId)
    expect(graph.nodes).toHaveLength(1)
    expect(graph.nodes[0].title).toBe('A renamed')
    expect(graph.nodes[0].optional).toBe(true)
    db.close()
  })

  it('does not delete a lesson merely absent from a save call', () => {
    const db = makeDb()
    const courseId = makeCourse(db)
    saveLessonGraph(db, courseId, [node({ id: 'a', title: 'A' }), node({ id: 'b', title: 'B' })], [])

    // A save with only "a" must NOT remove "b".
    saveLessonGraph(db, courseId, [node({ id: 'a', title: 'A' })], [])

    const graph = getLessonGraph(db, courseId)
    expect(graph.nodes.map((n) => n.id).sort()).toEqual(['a', 'b'])
    db.close()
  })

  it('replaces the edge set wholesale on each save', () => {
    const db = makeDb()
    const courseId = makeCourse(db)
    const nodes = [node({ id: 'a', title: 'A' }), node({ id: 'b', title: 'B' }), node({ id: 'c', title: 'C' })]
    saveLessonGraph(db, courseId, nodes, [{ fromLessonId: 'a', toLessonId: 'b' }])
    saveLessonGraph(db, courseId, nodes, [{ fromLessonId: 'a', toLessonId: 'c' }])

    const graph = getLessonGraph(db, courseId)
    expect(graph.edges).toEqual([{ fromLessonId: 'a', toLessonId: 'c' }])
    db.close()
  })
})

describe('deleteLessonNode', () => {
  it('explicitly removes a lesson, separate from saveLessonGraph', () => {
    const db = makeDb()
    const courseId = makeCourse(db)
    saveLessonGraph(db, courseId, [node({ id: 'a', title: 'A' })], [])

    deleteLessonNode(db, 'a')

    expect(getLessonGraph(db, courseId).nodes).toHaveLength(0)
    db.close()
  })
})
