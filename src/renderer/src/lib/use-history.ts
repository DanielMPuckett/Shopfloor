import * as React from 'react'

const MOST = 200

interface Steps<T> {
  past: T[]
  now: T
  future: T[]
  /** What the last change was about, so that typing one text is one step. */
  key?: string
}

export interface History<T> {
  now: T
  /** Changes with the same `key`, one after the other, are undone together. */
  change: (next: T, key?: string) => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
}

/** A value with undo and redo. */
export function useHistory<T>(start: T): History<T> {
  const [steps, setSteps] = React.useState<Steps<T>>({ past: [], now: start, future: [] })
  const change = React.useCallback(
    (next: T, key?: string): void =>
      setSteps((s) => (next === s.now ? s : { past: key != null && key === s.key ? s.past : [...s.past, s.now].slice(-MOST), now: next, future: [], key })),
    []
  )
  const undo = React.useCallback((): void => setSteps((s) => (s.past.length === 0 ? s : { past: s.past.slice(0, -1), now: s.past[s.past.length - 1], future: [s.now, ...s.future] })), [])
  const redo = React.useCallback((): void => setSteps((s) => (s.future.length === 0 ? s : { past: [...s.past, s.now], now: s.future[0], future: s.future.slice(1) })), [])
  return { now: steps.now, change, undo, redo, canUndo: steps.past.length > 0, canRedo: steps.future.length > 0 }
}
