// ---------------------------------------------------------------------------
// The guided lesson of a tool, shown beside it. A step can check what the
// learner did: the tool hands over what it shows, and the step looks at that.
// ---------------------------------------------------------------------------

export const LEVELS = ['beginner', 'intermediate', 'advanced'] as const
export type LessonLevel = (typeof LEVELS)[number]

export interface LessonStep<State = unknown> {
  title: string
  text: string
  /** Shows the command for something harmless to practise on, which Shopfloor puts in the project (`src/main/lessons/practice.ts`). */
  practice?: boolean
  /** Shown while the check still waits. */
  hint?: string
  /**
   * Whether the learner did it. `start` is how the tool was when the step began, so
   * that what was there before doesn't count. Without this, the step is only read.
   */
  done?: (now: State, start: State) => boolean
}

export interface ToolLesson<State = unknown> {
  /** Progress is kept under it, so it never changes. */
  id: string
  tool: string
  title: string
  level: LessonLevel
  minutes: number
  steps: readonly LessonStep<State>[]
}

/** Checks the steps against what the tool hands over, and then forgets that type: the list holds every tool's lessons. */
export function defineLesson<State>(lesson: ToolLesson<State>): ToolLesson {
  return lesson as ToolLesson
}
