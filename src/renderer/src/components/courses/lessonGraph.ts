import type { LessonBlockInput, LessonCompletionKind, LessonGraphEdge, LessonGraphNode } from '@shared/ipc-types'

/** What finishes a lesson follows from what is in it. */
export function completionKindOf(blocks: LessonBlockInput[]): LessonCompletionKind {
  if (blocks.some((b) => b.kind === 'code-task')) return 'code-task'
  return blocks.some((b) => b.kind === 'quiz' && (b.questions ?? []).length > 0) ? 'quiz' : 'view'
}

/** Every lesson that waits for this one, directly or through others. */
export function lessonsAfter(id: string, edges: LessonGraphEdge[]): Set<string> {
  const after = new Set<string>()
  const queue = [id]
  for (const from of queue) {
    for (const e of edges) {
      if (e.fromLessonId !== from || after.has(e.toLessonId)) continue
      after.add(e.toLessonId)
      queue.push(e.toLessonId)
    }
  }
  return after
}

export function newLesson(title: string): LessonGraphNode {
  return {
    id: crypto.randomUUID(),
    title,
    optional: false,
    trackName: null,
    trackColor: null,
    completionKind: 'view',
    joinType: 'and',
    tutorRulesRef: null,
    layoutX: null,
    layoutY: null
  }
}

/** Takes a lesson out. What waited for it now waits for what it waited for. */
export function edgesWithout(id: string, edges: LessonGraphEdge[]): LessonGraphEdge[] {
  const before = edges.filter((e) => e.toLessonId === id).map((e) => e.fromLessonId)
  const after = edges.filter((e) => e.fromLessonId === id).map((e) => e.toLessonId)
  const rest = edges.filter((e) => e.fromLessonId !== id && e.toLessonId !== id)
  const isThere = (from: string, to: string): boolean => rest.some((e) => e.fromLessonId === from && e.toLessonId === to)
  for (const fromLessonId of before) {
    for (const toLessonId of after) if (!isThere(fromLessonId, toLessonId)) rest.push({ fromLessonId, toLessonId })
  }
  return rest
}
