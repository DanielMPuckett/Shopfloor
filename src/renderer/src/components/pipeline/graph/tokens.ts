// docs/DESIGN.md's literal token values, hardcoded here for the graph surface —
// deliberately NOT the app's current --color-accent/--color-* CSS vars (see
// index.css), which still carry the purple-accent look DESIGN.md explicitly
// rejects and haven't been migrated to the new token set yet. Once that
// migration lands, this surface should switch to the migrated CSS vars
// instead of these literals (see .context/implementations/ux-designer-phase-e.md).
export const T = {
  ground: '#2b3235',
  floor: '#1e2427',
  side: '#252b2e',
  line: '#414b4f',
  ink: '#e9ece7',
  muted: '#9eabaf',
  waiting: '#6f7c81',
  running: '#5aa9e6',
  done: '#4fb3a9',
  needsYou: '#f2b705',
  failed: '#e4572e',
  font: '"Barlow Semi Condensed", system-ui, sans-serif',
  mono: '"IBM Plex Mono", ui-monospace, monospace'
} as const

export type GraphRunState = 'waiting' | 'running' | 'done' | 'needs-you' | 'failed'

export const STATE_COLOR: Record<GraphRunState, string> = {
  waiting: T.waiting,
  running: T.running,
  done: T.done,
  'needs-you': T.needsYou,
  failed: T.failed
}

// A small, deliberately-not-color-theorized palette for port *types* — kept
// visually distinct from the run-state palette above so a port's type is
// never mistaken for a node's run state.
const PORT_TYPE: Record<string, { label: string; color: string }> = {
  text: { label: 'Tx', color: '#5aa9e6' },
  image: { label: 'Im', color: '#4fb3a9' },
  pr: { label: 'PR', color: '#f2b705' },
  'agent-output': { label: 'Ao', color: '#9b8cf2' },
  any: { label: '\u2022', color: '#9eabaf' }
}

/**
 * `PortType` is `string & {}` (open) — a developer can name a custom item
 * kind. Any type string not in the built-in 5-entry palette above falls back
 * to its first two characters on a muted color, so an arbitrary custom port
 * type still reads as "some type", not a blank/crashing port.
 */
export function portMeta(type: string): { label: string; color: string } {
  return PORT_TYPE[type] ?? { label: type.slice(0, 2) || '?', color: T.muted }
}
