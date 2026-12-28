import * as React from 'react'
import { Layers, X, ArrowRight } from 'lucide-react'
import type { Edge, GraphNode } from '@shared/pipeline-types'
import { T, alpha } from './tokens'
import { nodeShapeKind } from './shapes'

// M2-07 — builder assistant: many-into-one detection & recommendation.
// See .context/implementations/ux-designer-m2-phase-d2.md (design) and
// .context/implementations/backend-engineer-m2-phase-d2.md (this pass) for
// the full rationale.

// Trigger threshold: 2+ distinct incoming edges landing on the same
// single-item input port (maxItems === 1) qualifies that node+port for the
// "run once per item" recommendation. The ticket's own prose example says 3,
// but waiting for 3 would let an obviously-wrong 2-into-1 wiring sit
// unflagged — this is the approved design deviation, kept as a named,
// easily-tunable constant rather than a magic literal so product can revisit
// it later. Don't change this without flagging it (see handoff).
export const MANY_INTO_ONE_THRESHOLD = 2

export interface ManyIntoOnePortCount {
  nodeId: string
  portId: string
  nodeName: string
  count: number
}

/** Stable identity for a node's single-item input port, used both as the dismiss-tracking key and as the React key for rendering. */
export function manyIntoOnePortKey(nodeId: string, portId: string): string {
  return `${nodeId}:${portId}`
}

/**
 * Every single-item input port (maxItems === 1) fed by 2 or more incoming
 * edges right now, keyed by `manyIntoOnePortKey`. Recomputed fresh from
 * `nodes`/`edges` on every call — this is the single source of truth for both
 * the port count badge (shown whenever count > 1, independent of dismissal)
 * and the recommendation callout (shown when count >= MANY_INTO_ONE_THRESHOLD
 * and not dismissed).
 *
 * Per-item nodes are excluded: once a node is converted, receiving many
 * items is the expected case, not something to flag (the badge has nothing
 * left to say post-conversion, per the approved design).
 */
export function computeManyIntoOnePortCounts(
  nodes: GraphNode[],
  edges: Edge[]
): Map<string, ManyIntoOnePortCount> {
  const result = new Map<string, ManyIntoOnePortCount>()
  for (const node of nodes) {
    if (nodeShapeKind(node) === 'per-item') continue
    for (const port of node.inputPorts) {
      if (port.maxItems !== 1) continue
      const count = edges.filter((e) => e.targetNodeId === node.id && e.targetPortId === port.id).length
      if (count > 1) {
        result.set(manyIntoOnePortKey(node.id, port.id), {
          nodeId: node.id,
          portId: port.id,
          nodeName: node.name,
          count
        })
      }
    }
  }
  return result
}

/**
 * Pure reconciliation step for the sticky dismiss state, factored out of the
 * React hook below so the exact "don't nag again immediately, but do reset
 * on a genuinely new instance" rule can be unit-tested without a renderer.
 *
 * Dismiss is sticky and deliberately does NOT reset just because the count
 * keeps climbing after dismissal — wiring a 4th item immediately after
 * dismissing at 3 must not re-nag (this is the ticket's own explicit
 * requirement; a naive "re-show if count > count-at-dismiss" rule fails it).
 * The dismissal only clears once the port's live count is later observed
 * back at <=1 (an edge was removed) — i.e. the condition genuinely went away
 * — so that a *later* climb back above the threshold is treated as a new
 * instance of the condition, not a continuation of the one just dismissed.
 *
 * `portCounts` only ever contains ports whose live count is > 1 (see
 * `computeManyIntoOnePortCounts`), so a dismissed key missing from it means
 * the count has dropped back to <=1 — exactly the reset condition.
 */
export function reconcileDismissed(
  dismissed: ReadonlySet<string>,
  portCounts: Map<string, ManyIntoOnePortCount>
): ReadonlySet<string> {
  let changed = false
  const next = new Set(dismissed)
  for (const key of dismissed) {
    if (!portCounts.has(key)) {
      next.delete(key)
      changed = true
    }
  }
  return changed ? next : dismissed
}

/** Whether the recommendation callout should be visible for this node+port right now. */
export function shouldShowManyIntoOneCallout(
  portCounts: Map<string, ManyIntoOnePortCount>,
  dismissed: ReadonlySet<string>,
  key: string,
  threshold: number = MANY_INTO_ONE_THRESHOLD
): boolean {
  const candidate = portCounts.get(key)
  return candidate != null && candidate.count >= threshold && !dismissed.has(key)
}

/**
 * Builder-local (in-memory, session-only — never persisted to the graph
 * model/DB, per the approved design) dismiss tracking for the many-into-one
 * recommendation, independently per node+port. Thin React wrapper around
 * `reconcileDismissed` — see that function's comment for the actual rule.
 */
export function useManyIntoOneDismissal(portCounts: Map<string, ManyIntoOnePortCount>): {
  isDismissed: (key: string) => boolean
  dismiss: (key: string) => void
} {
  const [dismissed, setDismissed] = React.useState<ReadonlySet<string>>(() => new Set())

  React.useEffect(() => {
    setDismissed((prev) => reconcileDismissed(prev, portCounts))
  }, [portCounts])

  return {
    isDismissed: (key) => dismissed.has(key),
    dismiss: (key) =>
      setDismissed((prev) => {
        const next = new Set(prev)
        next.add(key)
        return next
      })
  }
}

// ---------------------------------------------------------------------------
// Callout — inline, anchored under the affected node (not a modal/card/toast,
// per docs/DESIGN.md and the approved design). Visible-focus styling applied
// explicitly via onFocus/onBlur ring toggling, matching the ring convention
// GraphCanvas already uses for port/node selection (T.running box-shadow) —
// the throwaway mock used plain browser defaults and explicitly flagged this
// gap for the implementation pass.
// ---------------------------------------------------------------------------

function FocusRingButton({
  onClick,
  children,
  variant,
  ariaLabel
}: {
  onClick: () => void
  children: React.ReactNode
  variant: 'accept' | 'dismiss' | 'close'
  ariaLabel?: string
}): React.JSX.Element {
  const [focused, setFocused] = React.useState(false)
  const base: React.CSSProperties =
    variant === 'accept'
      ? {
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          background: T.needsYou,
          border: 'none',
          color: T.floor,
          padding: '5px 10px',
          fontFamily: T.font,
          fontWeight: 600,
          fontSize: 'var(--text-xs)'
        }
      : variant === 'dismiss'
        ? {
            background: 'transparent',
            border: `1px solid ${T.muted}`,
            color: T.muted,
            padding: '5px 10px',
            fontFamily: T.font,
            fontSize: 'var(--text-xs)'
          }
        : { background: 'transparent', border: 'none', color: T.muted, padding: 0 }
  return (
    <button
      type="button"
      onClick={onClick}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      aria-label={ariaLabel}
      style={{
        ...base,
        cursor: 'pointer',
        boxShadow: focused ? `0 0 0 2px ${T.ink}` : undefined,
        outline: 'none'
      }}
    >
      {children}
    </button>
  )
}

export function ManyIntoOneCallout({
  nodeName,
  count,
  onAccept,
  onDismiss
}: {
  nodeName: string
  count: number
  onAccept: () => void
  onDismiss: () => void
}): React.JSX.Element {
  return (
    <div
      role="status"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 10,
        padding: '8px 12px',
        border: `1px solid ${T.needsYou}`,
        background: alpha(T.needsYou, 10),
        color: T.ink,
        fontFamily: T.font,
        fontSize: 'var(--text-sm)',
        maxWidth: 360
      }}
    >
      <Layers size={15} color={T.needsYou} style={{ flexShrink: 0 }} />
      <span style={{ flex: 1 }}>
        <strong>{nodeName}</strong> will receive {count} items at once — want it to run once per item instead?
      </span>
      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
        <FocusRingButton onClick={onAccept} variant="accept">
          Run once per item <ArrowRight size={12} />
        </FocusRingButton>
        <FocusRingButton onClick={onDismiss} variant="dismiss">
          Not now
        </FocusRingButton>
        <FocusRingButton onClick={onDismiss} variant="close" ariaLabel="Dismiss recommendation">
          <X size={14} />
        </FocusRingButton>
      </div>
    </div>
  )
}
