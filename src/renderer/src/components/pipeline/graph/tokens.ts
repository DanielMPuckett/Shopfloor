// Short names for the design tokens in index.css, for components that style
// themselves inline. Always the token, never a literal colour, so a future light
// theme reaches these surfaces too.
export const T = {
  ground: 'var(--color-bg)',
  floor: 'var(--color-floor)',
  side: 'var(--color-bg-subtle)',
  node: 'var(--color-node)',
  line: 'var(--color-border)',
  ink: 'var(--color-text)',
  muted: 'var(--color-text-muted)',
  waiting: 'var(--color-waiting)',
  running: 'var(--color-running)',
  done: 'var(--color-done)',
  needsYou: 'var(--color-needs-you)',
  failed: 'var(--color-failed)',
  font: 'var(--font-sans)',
  mono: 'var(--font-mono)'
} as const

/** A token at part strength, for example `alpha(T.failed, 13)`. */
export function alpha(token: string, percent: number): string {
  return `color-mix(in srgb, ${token} ${percent}%, transparent)`
}

export type GraphRunState = 'waiting' | 'running' | 'done' | 'needs-you' | 'failed'

export const STATE_COLOR: Record<GraphRunState, string> = {
  waiting: T.waiting,
  running: T.running,
  done: T.done,
  'needs-you': T.needsYou,
  failed: T.failed
}
