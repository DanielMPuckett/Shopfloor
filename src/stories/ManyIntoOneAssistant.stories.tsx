/**
 * THROWAWAY DESIGN — not for production (ticket M2-07, design pass)
 *
 * What this shows: the builder-assistant recommendation that should appear
 * when the developer wires several upstream items into one downstream
 * node's single-item input port, suggesting converting that node into the
 * per-item node kind (M2-08, already built — see
 * src/renderer/src/components/pipeline/graph/shapes.ts's 'per-item'
 * NodeShapeKind: dashed outline, "runs per item · waits for all / fires
 * immediately" sub-label). This file is a self-contained mockup (same
 * convention as GraphBuilder.stories.tsx's throwaway Node/Port/Canvas/Frame
 * helpers) — it does NOT import the production GraphCanvas/Port/
 * EntryPointPanel components, by design: the recommendation UI doesn't
 * exist yet, so there's nothing production to drive, and a fresh mockup
 * keeps this story readable end to end without chasing into
 * GraphCanvas.tsx's larger state machine.
 *
 * Key decisions (full rationale in .context/implementations/ux-designer-m2-phase-d2.md):
 *
 * 1. Surfacing: an inline callout anchored directly under the affected
 *    node — not a modal, not a card, not a toast stack. Structurally it's
 *    the same idea as EntryPointPanel.tsx's "inline panel, lines divide
 *    regions" convention and GraphCanvas's existing incompatible-edge
 *    refusal banner (anchored to the canvas, auto-describes what happened
 *    in plain English) — but anchored to the *node*, not the canvas
 *    footer, because the recommendation is about one specific node, and a
 *    footer banner would get silently replaced if the developer then
 *    tripped the refusal banner elsewhere.
 *
 * 2. Copy is dynamic per the ticket's own example: "{node name} will
 *    receive {N} items at once — want it to run once per item instead?"
 *    N is always the live incoming-item count, never a generic "multiple
 *    items" — the developer should be able to tell at a glance whether this
 *    is the connection they just made.
 *
 * 3. Port-level cue (before the developer notices the callout): a small
 *    amber count badge on the port itself, top-left corner (the node's own
 *    run-state lamp already owns the top-right corner). Uses T.needsYou,
 *    the existing "needs you" amber — deliberately NOT T.failed red: this
 *    is a suggestion, not an error, and the edge IS valid (type-compatible,
 *    within minItems/maxItems) — nothing is refused.
 *
 * 4. Dismiss is sticky per node for the session, not time-boxed and not
 *    cleared by the count going up. Rationale: the ticket explicitly calls
 *    out that wiring a 4th item right after dismissing at 3 must NOT nag
 *    again — a "re-show if count increases" rule would violate that
 *    immediately. Instead: dismissing a node's recommendation suppresses it
 *    until the port's incoming count drops back to 1 or fewer (an edge is
 *    removed) and later climbs back above the trigger threshold — that's
 *    treated as a new instance of the condition, not a continuation of the
 *    one just dismissed. See the "Dismiss then rewire" stories below for
 *    both branches (stays suppressed vs. genuinely resets).
 *
 * Open questions for the implementing engineer: see the implementation doc.
 */
import React, { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Layers, X, ArrowRight } from 'lucide-react'

// ---------------------------------------------------------------------------
// docs/DESIGN.md tokens, hardcoded (same rationale as every other graph
// exploration file: the app's current CSS vars still carry the look
// docs/DESIGN.md rejects)
// ---------------------------------------------------------------------------

const T = {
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
}

const PORT_TYPE: Record<string, { label: string; color: string }> = {
  text: { label: 'Tx', color: '#5aa9e6' },
  image: { label: 'Im', color: '#4fb3a9' },
  'agent-output': { label: 'Ao', color: '#9b8cf2' },
  any: { label: '\u2022', color: '#9eabaf' }
}
function portMeta(type: string): { label: string; color: string } {
  return PORT_TYPE[type] ?? { label: type.slice(0, 2), color: T.muted }
}

function Frame({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div style={{ background: T.floor, padding: 24, minHeight: '100vh', fontFamily: T.font }}>{children}</div>
}

function Canvas({
  width,
  height,
  children,
  edges
}: {
  width: number
  height: number
  children: React.ReactNode
  edges?: Array<{ from: { x: number; y: number }; to: { x: number; y: number } }>
}): React.JSX.Element {
  return (
    <div
      style={{
        position: 'relative',
        width,
        height,
        background: `${T.floor} radial-gradient(${T.line} 1px, transparent 1px)`,
        backgroundSize: '22px 22px',
        border: `1px solid ${T.line}`,
        overflow: 'visible'
      }}
    >
      <svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
        {edges?.map((e, i) => {
          const mx = (e.from.x + e.to.x) / 2
          const d = `M${e.from.x} ${e.from.y} C${mx} ${e.from.y} ${mx} ${e.to.y} ${e.to.x} ${e.to.y}`
          return (
            <React.Fragment key={i}>
              <path d={d} fill="none" stroke={T.line} strokeWidth={6} opacity={0.4} />
              <path d={d} fill="none" stroke={T.muted} strokeWidth={2} />
            </React.Fragment>
          )
        })}
      </svg>
      {children}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Port — same visual convention as Port.tsx (shape = direction, abbreviation
// = type), plus the new count badge (decision 3 above) for an input port fed
// by more than one incoming edge.
// ---------------------------------------------------------------------------

function MockPort({
  side,
  index,
  total,
  type,
  size,
  incomingCount
}: {
  side: 'in' | 'out'
  index: number
  total: number
  type: string
  size: number
  incomingCount?: number
}): React.JSX.Element {
  const meta = portMeta(type)
  const spacing = size / (total + 1)
  const top = spacing * (index + 1) - 7
  const shape: React.CSSProperties =
    side === 'in'
      ? { transform: 'translate(-50%, -50%) rotate(45deg)', borderRadius: 2 }
      : { transform: 'translate(-50%, -50%)', borderRadius: '50%' }
  return (
    <div
      style={{
        position: 'absolute',
        left: side === 'in' ? 0 : size,
        top,
        width: 15,
        height: 15,
        border: `2px solid ${meta.color}`,
        background: T.floor,
        color: meta.color,
        fontSize: 7,
        fontWeight: 700,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: T.mono,
        ...shape
      }}
    >
      <span style={{ transform: side === 'in' ? 'rotate(-45deg)' : undefined }}>{meta.label}</span>
      {incomingCount != null && incomingCount > 1 && (
        <div
          title={`${incomingCount} items wired into this port at once`}
          style={{
            position: 'absolute',
            top: -8,
            left: -8,
            transform: 'rotate(-45deg)',
            width: 15,
            height: 15,
            borderRadius: '50%',
            background: T.needsYou,
            color: T.floor,
            border: `2px solid ${T.floor}`,
            fontFamily: T.font,
            fontWeight: 700,
            fontSize: 9,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          {incomingCount}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Node — plain / per-item shapes, same read as shapes.ts
// ---------------------------------------------------------------------------

function MockNode({
  name,
  x,
  y,
  size = 84,
  perItem = false,
  inType = 'agent-output',
  incomingCount
}: {
  name: string
  x: number
  y: number
  size?: number
  perItem?: boolean
  inType?: string
  incomingCount?: number
}): React.JSX.Element {
  return (
    <div style={{ position: 'absolute', left: x, top: y, width: size }}>
      <div
        style={{
          position: 'relative',
          width: size,
          height: size,
          background: T.ground,
          border: `2px solid ${T.line}`,
          boxShadow: `0 3px 0 0 ${T.side}`,
          borderRadius: perItem ? 10 : 4,
          outline: perItem ? `3px dashed ${T.ink}` : undefined,
          outlineOffset: perItem ? 3 : undefined
        }}
      >
        <MockPort side="in" index={0} total={1} type={inType} size={size} incomingCount={incomingCount} />
        <MockPort side="out" index={0} total={1} type="agent-output" size={size} />
      </div>
      <div style={{ textAlign: 'center', marginTop: 8, fontFamily: T.font, color: T.ink, fontSize: 13 }}>{name}</div>
      {perItem && (
        <div style={{ textAlign: 'center', fontFamily: T.font, color: T.muted, fontSize: 11 }}>
          runs per item · fires immediately
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// The recommendation callout itself (decisions 1 & 2 above)
// ---------------------------------------------------------------------------

function ManyIntoOneCallout({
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
        marginTop: 10,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 10,
        padding: '8px 12px',
        border: `1px solid ${T.needsYou}`,
        background: `${T.needsYou}1a`,
        color: T.ink,
        fontFamily: T.font,
        fontSize: 13,
        maxWidth: 360
      }}
    >
      <Layers size={15} color={T.needsYou} style={{ flexShrink: 0 }} />
      <span style={{ flex: 1 }}>
        <strong>{nodeName}</strong> will receive {count} items at once — want it to run once per item instead?
      </span>
      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
        <button
          type="button"
          onClick={onAccept}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            background: T.needsYou,
            border: 'none',
            color: T.floor,
            padding: '5px 10px',
            fontFamily: T.font,
            fontWeight: 600,
            fontSize: 12,
            cursor: 'pointer'
          }}
        >
          Run once per item <ArrowRight size={12} />
        </button>
        <button
          type="button"
          onClick={onDismiss}
          style={{
            background: 'transparent',
            border: `1px solid ${T.muted}`,
            color: T.muted,
            padding: '5px 10px',
            fontFamily: T.font,
            fontSize: 12,
            cursor: 'pointer'
          }}
        >
          Not now
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss recommendation"
          style={{ background: 'transparent', border: 'none', color: T.muted, cursor: 'pointer', padding: 0 }}
        >
          <X size={14} />
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------

const meta: Meta = {
  title: 'Pipeline/Many-into-one assistant (M2-07 exploration)',
  // An early exploration with its own colours. Hidden from the component list Claude reads.
  tags: ['!manifest'],
  parameters: { layout: 'fullscreen' }
}
export default meta
type Story = StoryObj

// 1. Baseline — a single incoming edge, no cue at all. Establishes the
//    "nothing to see here" state the rest of the stories contrast against.
export const SingleItemBaseline: Story = {
  name: '1. Single upstream item — no badge, no recommendation',
  render: () => (
    <Frame>
      <div style={{ color: T.muted, fontSize: 12, marginBottom: 12, maxWidth: 520 }}>
        One upstream node feeding one item into "Summarize" — ordinary port, no count badge, no recommendation.
        This is the quiet default every other story below is a deviation from.
      </div>
      <Canvas
        width={700}
        height={260}
        edges={[{ from: { x: 144, y: 160 }, to: { x: 340, y: 160 } }]}
      >
        <MockNode name="Fetch ticket" x={60} y={118} />
        <MockNode name="Summarize" x={340} y={118} />
      </Canvas>
    </Frame>
  )
}

// 2. Trigger condition live — port badge appears the instant a 2nd edge
//    lands on the same port, callout appears under the node at the same
//    time. Chosen trigger threshold: 2+ distinct incoming edges on one
//    input port (not 3 — the ticket's example text happens to say 3, but
//    waiting for 3 would let an obviously-wrong 2-into-1 wiring sit
//    unflagged; the copy always reports the true live count regardless of
//    threshold).
function TriggerDemo({ count }: { count: number }): React.JSX.Element {
  const [dismissed, setDismissed] = useState(false)
  const nodeX = 420
  const nodeY = 160
  const sources = Array.from({ length: count }, (_, i) => ({
    name: `Item ${i + 1}`,
    y: 60 + i * 90
  }))
  return (
    <Canvas
      width={760}
      height={Math.max(320, 60 + count * 90 + 120)}
      edges={sources.map((s) => ({ from: { x: 144, y: s.y + 42 }, to: { x: nodeX, y: nodeY + 42 } }))}
    >
      {sources.map((s) => (
        <MockNode key={s.name} name={s.name} x={60} y={s.y} size={84} />
      ))}
      <MockNode name="Review all" x={nodeX} y={nodeY} incomingCount={count} />
      {!dismissed && (
        <div style={{ position: 'absolute', left: nodeX - 30, top: nodeY + 130, width: 380 }}>
          <ManyIntoOneCallout
            nodeName="Review all"
            count={count}
            onAccept={() => undefined}
            onDismiss={() => setDismissed(true)}
          />
        </div>
      )}
    </Canvas>
  )
}

export const TwoItemsTrigger: Story = {
  name: '2a. 2 upstream items — badge + recommendation appear',
  render: () => (
    <Frame>
      <div style={{ color: T.muted, fontSize: 12, marginBottom: 12, maxWidth: 520 }}>
        A 2nd edge lands on "Review all"'s single input port. The port immediately shows an amber "2" badge
        (top-left corner — the run-state lamp already owns top-right); the callout appears under the node at the
        same time, reporting the live count.
      </div>
      <TriggerDemo count={2} />
    </Frame>
  )
}

export const ThreeItemsTrigger: Story = {
  name: '2b. 3 upstream items — copy matches the ticket\'s exact example',
  render: () => (
    <Frame>
      <TriggerDemo count={3} />
    </Frame>
  )
}

// 3. Accept — converts the node into the real per-item shape (M2-08's
//    dashed-outline shape + sub-label), in place, no confirmation dialog
//    (accepting isn't destructive — see decision notes).
function AcceptDemo(): React.JSX.Element {
  const [accepted, setAccepted] = useState(false)
  const nodeX = 420
  const nodeY = 160
  const sources = [0, 1, 2].map((i) => ({ name: `Item ${i + 1}`, y: 60 + i * 90 }))
  return (
    <Canvas
      width={760}
      height={420}
      edges={sources.map((s) => ({ from: { x: 144, y: s.y + 42 }, to: { x: nodeX, y: nodeY + 42 } }))}
    >
      {sources.map((s) => (
        <MockNode key={s.name} name={s.name} x={60} y={s.y} />
      ))}
      <MockNode name="Review all" x={nodeX} y={nodeY} incomingCount={accepted ? undefined : 3} perItem={accepted} />
      {!accepted && (
        <div style={{ position: 'absolute', left: nodeX - 30, top: nodeY + 130, width: 380 }}>
          <ManyIntoOneCallout nodeName="Review all" count={3} onAccept={() => setAccepted(true)} onDismiss={() => undefined} />
        </div>
      )}
      {accepted && (
        <div style={{ position: 'absolute', left: nodeX - 30, top: nodeY + 130, color: T.done, fontSize: 12 }}>
          Converted to a per-item node. The badge is gone — a per-item node is supposed to receive many items.
        </div>
      )}
    </Canvas>
  )
}

export const AcceptConvertsNode: Story = {
  name: '3. Accept — node converts to per-item in place',
  render: () => (
    <Frame>
      <div style={{ color: T.muted, fontSize: 12, marginBottom: 12, maxWidth: 520 }}>
        Click "Run once per item". No confirmation dialog — this isn't destructive, the graph's edges are
        unchanged, only the node's kind and shape change. Once converted, the "many items" badge disappears: a
        per-item node receiving many items is the expected, not-a-problem case, so the cue that exists only to
        flag an ordinary node in the wrong shape has nothing left to say.
      </div>
      <AcceptDemo />
    </Frame>
  )
}

// 4. Dismiss — sticky per-node, does not re-nag when a 4th item is wired
//    immediately after (decision 4 above). A second story shows the one
//    case that DOES legitimately reset it: the count drops back to 1 (an
//    edge removed) and later climbs past the threshold again.
function DismissStickyDemo(): React.JSX.Element {
  const [count, setCount] = useState(3)
  // Sticky dismiss: survives the count going up. Only cleared if the count
  // is ever observed back at <=1 (see the effect below) — i.e. the
  // "many items" condition actually went away and came back, rather than
  // just continuing to climb.
  const [dismissed, setDismissed] = useState(false)
  React.useEffect(() => {
    if (count <= 1 && dismissed) setDismissed(false)
  }, [count, dismissed])

  const nodeX = 420
  const nodeY = 160
  const sources = Array.from({ length: count }, (_, i) => ({ name: `Item ${i + 1}`, y: 40 + i * 70 }))

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <button
          type="button"
          onClick={() => setCount((c) => c + 1)}
          style={{ background: T.running, border: 'none', color: T.floor, padding: '6px 12px', fontFamily: T.font, cursor: 'pointer' }}
        >
          Wire one more item ({count} &rarr; {count + 1})
        </button>
        <button
          type="button"
          onClick={() => setCount((c) => Math.max(0, c - 1))}
          style={{ background: 'transparent', border: `1px solid ${T.muted}`, color: T.muted, padding: '6px 12px', fontFamily: T.font, cursor: 'pointer' }}
        >
          Remove an item ({count} &rarr; {Math.max(0, count - 1)})
        </button>
      </div>
      <Canvas
        width={760}
        height={Math.max(300, 40 + count * 70 + 140)}
        edges={sources.map((s) => ({ from: { x: 144, y: s.y + 42 }, to: { x: nodeX, y: nodeY + 42 } }))}
      >
        {sources.map((s) => (
          <MockNode key={s.name} name={s.name} x={60} y={s.y} size={70} />
        ))}
        <MockNode name="Review all" x={nodeX} y={nodeY} incomingCount={count > 1 ? count : undefined} />
        {count > 1 && !dismissed && (
          <div style={{ position: 'absolute', left: nodeX - 30, top: nodeY + 130, width: 380 }}>
            <ManyIntoOneCallout
              nodeName="Review all"
              count={count}
              onAccept={() => undefined}
              onDismiss={() => setDismissed(true)}
            />
          </div>
        )}
        {count > 1 && dismissed && (
          <div style={{ position: 'absolute', left: nodeX - 30, top: nodeY + 130, color: T.muted, fontSize: 12, maxWidth: 380 }}>
            Dismissed for this node. The badge is still there (the condition is still true), but the callout stays
            quiet even as the count keeps climbing — wiring more items right after dismissing does not re-open it.
            Bring the count back to 1 or fewer, then back above the threshold, to see it reset.
          </div>
        )}
      </Canvas>
    </div>
  )
}

export const DismissIsSticky: Story = {
  name: '4. Dismiss — stays quiet through further rewiring, resets only if the count drops back to 1',
  render: () => (
    <Frame>
      <div style={{ color: T.muted, fontSize: 12, marginBottom: 12, maxWidth: 560 }}>
        Dismiss the recommendation, then click "Wire one more item" a few times — it stays dismissed. Click "Remove
        an item" down to 1, then "Wire one more item" back up past the threshold — the condition is treated as new,
        so the recommendation reappears.
      </div>
      <DismissStickyDemo />
    </Frame>
  )
}
