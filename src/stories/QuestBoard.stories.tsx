/**
 * UX Prototype — Factory Game / Quest Board
 * Ticket: S5-03
 * Variants awaiting developer approval before backend proceeds.
 *
 * SET A — Quest Kanban Board (3 layout variants)
 * SET B — Sidebar Quest Indicator (3 compact variants)
 *
 * Switcher: ← → arrow buttons (bottom-right) or keyboard arrows to cycle variants.
 * All data is hardcoded mock data — no IPC.
 */

import React, { useState, useEffect, useCallback } from 'react'
import type { Meta, StoryObj } from '@storybook/react'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type QuestStatus = 'backlog' | 'active' | 'cleared'

interface Quest {
  id: string
  title: string
  description: string
  status: QuestStatus
  xp: number
  runsSucceeded: number
  runsTotal: number
}

// ---------------------------------------------------------------------------
// Mock data
// ---------------------------------------------------------------------------

const MOCK_QUESTS: Quest[] = [
  { id: 'q1', title: 'Implement Auth Middleware', description: 'Add JWT validation to all protected routes. Ensure token refresh works correctly.', status: 'backlog', xp: 150, runsSucceeded: 0, runsTotal: 0 },
  { id: 'q2', title: 'Migrate Legacy API', description: 'Port REST endpoints to new service layer. Update all callers.', status: 'backlog', xp: 200, runsSucceeded: 0, runsTotal: 0 },
  { id: 'q3', title: 'Add E2E Test Suite', description: 'Cover critical user flows with Playwright tests.', status: 'backlog', xp: 120, runsSucceeded: 2, runsTotal: 5 },
  { id: 'q4', title: 'Optimize DB Queries', description: 'Profile and add indexes for N+1 patterns in the pipeline runner.', status: 'backlog', xp: 90, runsSucceeded: 0, runsTotal: 0 },
  { id: 'q5', title: 'Refactor Provider Layer', description: 'Extract Ollama-specific logic into a proper provider adapter.', status: 'active', xp: 175, runsSucceeded: 8, runsTotal: 10 },
  { id: 'q6', title: 'Fix Token Hardcode', description: 'Replace hardcoded Ollama provider in runner.ts with dynamic routing.', status: 'cleared', xp: 80, runsSucceeded: 3, runsTotal: 3 },
  { id: 'q7', title: 'Dark Mode Polish', description: 'Audit all components for hover-direction bugs on dark surfaces.', status: 'cleared', xp: 60, runsSucceeded: 2, runsTotal: 2 },
]

const STATUS_COLORS: Record<QuestStatus, string> = {
  backlog: 'var(--color-text-faint)',
  active: 'var(--color-accent)',
  cleared: 'var(--color-success)',
}

const STATUS_LABELS: Record<QuestStatus, string> = {
  backlog: 'BACKLOG',
  active: 'ACTIVE',
  cleared: 'CLEARED',
}
void STATUS_LABELS

// ---------------------------------------------------------------------------
// Variant Switcher
// ---------------------------------------------------------------------------

type Variant = 'A' | 'B' | 'C'
const VARIANT_LABELS: Record<Variant, string> = { A: 'Dense List', B: 'Card Grid', C: 'Kanban Swimlanes' }
const SIDEBAR_VARIANT_LABELS: Record<Variant, string> = { A: 'Text + Fill Bar', B: 'Pill Badge', C: 'Mini Card' }
void SIDEBAR_VARIANT_LABELS

function VariantSwitcher({
  current,
  labels,
  onChange,
}: {
  current: Variant
  labels: Record<Variant, string>
  onChange: (v: Variant) => void
}) {
  const variants: Variant[] = ['A', 'B', 'C']
  const idx = variants.indexOf(current)

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') onChange(variants[(idx + 2) % 3])
      if (e.key === 'ArrowRight') onChange(variants[(idx + 1) % 3])
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [idx, onChange])

  return (
    <div style={{
      position: 'fixed', bottom: 24, right: 24, zIndex: 9999,
      display: 'flex', alignItems: 'center', gap: 8,
      background: 'var(--color-bg-raised)', border: '1px solid var(--color-border)',
      borderRadius: 999, padding: '6px 14px', boxShadow: '0 4px 16px rgba(0,0,0,0.3)',
    }}>
      <button onClick={() => onChange(variants[(idx + 2) % 3])} style={{ background: 'none', border: 'none', color: 'var(--color-text-muted)', cursor: 'pointer', fontSize: 14, padding: '0 4px' }}>←</button>
      {variants.map((v) => (
        <button key={v} onClick={() => onChange(v)} style={{
          background: v === current ? 'var(--color-accent)' : 'none',
          border: 'none', borderRadius: 999,
          color: v === current ? '#fff' : 'var(--color-text-muted)',
          cursor: 'pointer', fontSize: 11, fontWeight: 600, padding: '3px 10px',
          transition: 'all 0.15s',
        }}>
          {v}: {labels[v]}
        </button>
      ))}
      <button onClick={() => onChange(variants[(idx + 1) % 3])} style={{ background: 'none', border: 'none', color: 'var(--color-text-muted)', cursor: 'pointer', fontSize: 14, padding: '0 4px' }}>→</button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// SET A — Quest Board variants
// ---------------------------------------------------------------------------

type BoardState = 'empty' | 'full' | 'dragging'

function ProgressPill({ succeeded, total }: { succeeded: number; total: number }) {
  if (total === 0) return <span style={{ fontSize: 11, color: 'var(--color-text-faint)' }}>—</span>
  const pct = Math.round((succeeded / total) * 100)
  return (
    <span style={{
      fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 999,
      background: 'var(--color-bg-raised)', color: pct === 100 ? 'var(--color-success)' : 'var(--color-text-muted)',
    }}>
      {succeeded}/{total}
    </span>
  )
}

function ProgressBar({ succeeded, total }: { succeeded: number; total: number }) {
  if (total === 0) return <div style={{ height: 3, background: 'var(--color-border)', borderRadius: 999 }} />
  const pct = (succeeded / total) * 100
  return (
    <div style={{ height: 3, background: 'var(--color-border)', borderRadius: 999, overflow: 'hidden' }}>
      <div style={{ height: '100%', width: `${pct}%`, background: pct === 100 ? 'var(--color-success)' : 'var(--color-accent)', borderRadius: 999, transition: 'width 0.3s' }} />
    </div>
  )
}

function XPBadge({ xp }: { xp: number }) {
  return (
    <span style={{
      fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 999,
      background: 'rgba(99,102,241,0.15)', color: 'var(--color-accent)',
    }}>
      +{xp} XP
    </span>
  )
}

function EmptyColumn({ status }: { status: QuestStatus }) {
  const messages: Record<QuestStatus, string> = {
    backlog: 'No production orders queued',
    active: 'Factory floor is idle',
    cleared: 'No completed missions yet',
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '32px 16px', color: 'var(--color-text-faint)', textAlign: 'center' }}>
      <div style={{ fontSize: 24, marginBottom: 8 }}>{status === 'active' ? '⚙️' : status === 'cleared' ? '✓' : '📋'}</div>
      <div style={{ fontSize: 12 }}>{messages[status]}</div>
    </div>
  )
}

// Variant A — Dense List
function DenseListColumn({ title, quests, isDragging }: { title: string; quests: Quest[]; isDragging?: boolean }) {
  return (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', color: 'var(--color-text-muted)' }}>{title}</span>
        <span style={{ fontSize: 11, color: 'var(--color-text-faint)' }}>{quests.length}</span>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '4px 0' }}>
        {quests.length === 0 && <EmptyColumn status={title.toLowerCase() as QuestStatus} />}
        {quests.map((q, i) => (
          <div key={q.id} style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '7px 12px',
            opacity: isDragging && i === 0 ? 0.4 : 1,
            transition: 'background 0.1s',
            cursor: 'grab',
            borderLeft: `3px solid ${STATUS_COLORS[q.status]}`,
            marginBottom: 1,
            background: 'transparent',
          }}
            onMouseEnter={e => (e.currentTarget.style.background = 'var(--color-bg-raised)')}
            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
          >
            <span style={{ fontSize: 11, color: 'var(--color-text-faint)', cursor: 'grab', flexShrink: 0 }}>⠿</span>
            <span style={{ flex: 1, fontSize: 13, color: 'var(--color-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{q.title}</span>
            <ProgressPill succeeded={q.runsSucceeded} total={q.runsTotal} />
          </div>
        ))}
      </div>
    </div>
  )
}

// Variant B — Card Grid
function CardGridColumn({ title, quests, status }: { title: string; quests: Quest[]; status: QuestStatus }) {
  return (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', color: 'var(--color-text-muted)' }}>{title}</span>
        <span style={{ fontSize: 11, background: 'var(--color-bg-raised)', color: 'var(--color-text-faint)', padding: '1px 7px', borderRadius: 999 }}>{quests.length}</span>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {quests.length === 0 && <EmptyColumn status={status} />}
        {quests.map((q) => (
          <div key={q.id} style={{
            background: 'var(--color-bg-raised)', border: '1px solid var(--color-border)',
            borderRadius: 8, padding: 12, cursor: 'pointer',
            transition: 'border-color 0.15s',
          }}
            onMouseEnter={e => (e.currentTarget.style.borderColor = 'var(--color-accent)')}
            onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--color-border)')}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 4 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text)', flex: 1 }}>{q.title}</span>
              <XPBadge xp={q.xp} />
            </div>
            <p style={{ fontSize: 12, color: 'var(--color-text-muted)', margin: '0 0 8px', lineHeight: 1.5, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{q.description}</p>
            <ProgressBar succeeded={q.runsSucceeded} total={q.runsTotal} />
          </div>
        ))}
      </div>
    </div>
  )
}

// Variant C — Kanban with Swimlanes
function SwimlaneColumn({ title, quests, status, isActive }: { title: string; quests: Quest[]; status: QuestStatus; isActive?: boolean }) {
  const totalXP = quests.reduce((s, q) => s + q.xp, 0)
  return (
    <div style={{
      flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column',
      background: isActive ? 'rgba(99,102,241,0.04)' : 'transparent',
      borderRadius: 10, border: isActive ? '1px solid rgba(99,102,241,0.2)' : '1px solid transparent',
    }}>
      <div style={{ padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', color: isActive ? 'var(--color-accent)' : 'var(--color-text-muted)' }}>{title}</span>
          <span style={{ fontSize: 11, background: isActive ? 'rgba(99,102,241,0.15)' : 'var(--color-bg-raised)', color: isActive ? 'var(--color-accent)' : 'var(--color-text-faint)', padding: '1px 7px', borderRadius: 999 }}>{quests.length}</span>
        </div>
        {totalXP > 0 && <span style={{ fontSize: 10, color: 'var(--color-text-faint)' }}>⚡ {totalXP} XP</span>}
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {quests.length === 0 && <EmptyColumn status={status} />}
        {quests.map((q) => (
          <div key={q.id} style={{
            background: 'var(--color-bg-raised)', border: '1px solid var(--color-border)',
            borderRadius: 8, padding: '10px 12px', cursor: 'grab',
          }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 4 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text)', flex: 1, marginRight: 8 }}>{q.title}</span>
              <XPBadge xp={q.xp} />
            </div>
            <p style={{ fontSize: 12, color: 'var(--color-text-muted)', margin: '0 0 8px', lineHeight: 1.5, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{q.description}</p>
            <ProgressBar succeeded={q.runsSucceeded} total={q.runsTotal} />
          </div>
        ))}
      </div>
    </div>
  )
}

type BoardVariant = 'A' | 'B' | 'C'

function QuestBoardPrototype({ initialVariant, initialState }: { initialVariant: BoardVariant; initialState: BoardState }) {
  const [variant, setVariant] = useState<BoardVariant>(initialVariant)
  const [state, setState] = useState<BoardState>(initialState)

  const quests = state === 'empty' ? [] : MOCK_QUESTS
  const backlog = quests.filter(q => q.status === 'backlog')
  const active = quests.filter(q => q.status === 'active')
  const cleared = quests.filter(q => q.status === 'cleared')

  const handleVariantChange = useCallback((v: BoardVariant) => setVariant(v), [])

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--color-bg)', fontFamily: 'var(--font-sans)' }}>
      {/* Header */}
      <div style={{ padding: '12px 20px', borderBottom: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h1 style={{ fontSize: 15, fontWeight: 700, color: 'var(--color-text)', margin: 0 }}>Production Orders</h1>
          <p style={{ fontSize: 12, color: 'var(--color-text-muted)', margin: 0 }}>Shopfloor Factory · 7 quests</p>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {(['empty', 'full', 'dragging'] as BoardState[]).map(s => (
            <button key={s} onClick={() => setState(s)} style={{
              fontSize: 11, padding: '4px 10px', borderRadius: 6, cursor: 'pointer', fontWeight: 600,
              background: state === s ? 'var(--color-accent)' : 'var(--color-bg-raised)',
              color: state === s ? '#fff' : 'var(--color-text-muted)',
              border: '1px solid var(--color-border)',
            }}>{s}</button>
          ))}
        </div>
      </div>

      {/* Board */}
      <div style={{ flex: 1, display: 'flex', gap: 1, overflow: 'hidden', background: 'var(--color-border)' }}>
        {variant === 'A' && (
          <>
            <div style={{ flex: 1, background: 'var(--color-bg)', display: 'flex', flexDirection: 'column' }}>
              <DenseListColumn title="BACKLOG" quests={backlog} />
            </div>
            <div style={{ flex: 1, background: 'var(--color-bg)', display: 'flex', flexDirection: 'column' }}>
              <DenseListColumn title="ACTIVE" quests={active} isDragging={state === 'dragging'} />
            </div>
            <div style={{ flex: 1, background: 'var(--color-bg)', display: 'flex', flexDirection: 'column' }}>
              <DenseListColumn title="CLEARED" quests={cleared} />
            </div>
          </>
        )}
        {variant === 'B' && (
          <>
            <div style={{ flex: 1, background: 'var(--color-bg)', display: 'flex', flexDirection: 'column' }}>
              <CardGridColumn title="BACKLOG" quests={backlog} status="backlog" />
            </div>
            <div style={{ flex: 1, background: 'var(--color-bg)', display: 'flex', flexDirection: 'column' }}>
              <CardGridColumn title="ACTIVE" quests={active} status="active" />
            </div>
            <div style={{ flex: 1, background: 'var(--color-bg)', display: 'flex', flexDirection: 'column' }}>
              <CardGridColumn title="CLEARED" quests={cleared} status="cleared" />
            </div>
          </>
        )}
        {variant === 'C' && (
          <div style={{ flex: 1, display: 'flex', gap: 12, padding: 16, background: 'var(--color-bg)' }}>
            <SwimlaneColumn title="BACKLOG" quests={backlog} status="backlog" />
            <SwimlaneColumn title="ACTIVE" quests={active} status="active" isActive />
            <SwimlaneColumn title="CLEARED" quests={cleared} status="cleared" />
          </div>
        )}
      </div>

      <VariantSwitcher current={variant} labels={VARIANT_LABELS} onChange={handleVariantChange} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// SET B — Sidebar Quest Indicator
// ---------------------------------------------------------------------------

const ACTIVE_QUEST = MOCK_QUESTS.find(q => q.status === 'active')!

function SidebarVariantA({ quest }: { quest: Quest | null }) {
  if (!quest) return (
    <div style={{ padding: '8px 10px' }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', color: 'var(--color-text-faint)', marginBottom: 2 }}>PRODUCTION ORDER</div>
      <div style={{ fontSize: 12, color: 'var(--color-text-faint)', fontStyle: 'italic' }}>No active quest</div>
    </div>
  )
  const pct = quest.runsTotal > 0 ? (quest.runsSucceeded / quest.runsTotal) * 100 : 0
  return (
    <div style={{ padding: '8px 10px' }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', color: 'var(--color-text-faint)', marginBottom: 2 }}>PRODUCTION ORDER</div>
      <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--color-text)', marginBottom: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{quest.title}</div>
      <div style={{ height: 3, background: 'var(--color-border)', borderRadius: 999 }}>
        <div style={{ height: '100%', width: `${pct}%`, background: 'var(--color-accent)', borderRadius: 999 }} />
      </div>
      <div style={{ fontSize: 10, color: 'var(--color-text-faint)', marginTop: 3 }}>{quest.runsSucceeded}/{quest.runsTotal} waves</div>
    </div>
  )
}

function SidebarVariantB({ quest }: { quest: Quest | null }) {
  if (!quest) return (
    <div style={{ padding: '6px 10px' }}>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: 'var(--color-bg-raised)', border: '1px solid var(--color-border)', borderRadius: 999, padding: '3px 10px' }}>
        <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--color-text-faint)', display: 'inline-block' }} />
        <span style={{ fontSize: 11, color: 'var(--color-text-faint)' }}>No active quest</span>
      </div>
    </div>
  )
  const pct = quest.runsTotal > 0 ? (quest.runsSucceeded / quest.runsTotal) * 100 : 0
  const isStalled = quest.runsTotal > 2 && pct < 30
  return (
    <div style={{ padding: '6px 10px' }}>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: 'var(--color-bg-raised)', border: '1px solid var(--color-border)', borderRadius: 999, padding: '3px 10px', maxWidth: '100%' }}>
        <span style={{ width: 6, height: 6, borderRadius: '50%', background: isStalled ? 'var(--color-warning)' : 'var(--color-success)', flexShrink: 0, display: 'inline-block' }} />
        <span style={{ fontSize: 11, color: 'var(--color-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{quest.title}</span>
      </div>
    </div>
  )
}

function SidebarVariantC({ quest }: { quest: Quest | null }) {
  if (!quest) return (
    <div style={{ margin: '0 8px', padding: '8px 10px', background: 'var(--color-bg-raised)', border: '1px solid var(--color-border)', borderRadius: 8 }}>
      <div style={{ fontSize: 11, color: 'var(--color-text-faint)', textAlign: 'center' }}>No active quest</div>
    </div>
  )
  return (
    <div style={{ margin: '0 8px', padding: '8px 10px', background: 'var(--color-bg-raised)', border: '1px solid var(--color-border)', borderRadius: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{quest.title}</span>
        <XPBadge xp={quest.xp} />
      </div>
      <ProgressBar succeeded={quest.runsSucceeded} total={quest.runsTotal} />
    </div>
  )
}

type SidebarVariant = 'A' | 'B' | 'C'
const SIDEBAR_LABELS: Record<SidebarVariant, string> = { A: 'Text + Fill Bar', B: 'Pill Badge', C: 'Mini Card' }

function SidebarIndicatorPrototype({ initialVariant, hasQuest }: { initialVariant: SidebarVariant; hasQuest: boolean }) {
  const [variant, setVariant] = useState<SidebarVariant>(initialVariant)
  const [active, setActive] = useState(hasQuest)
  const quest = active ? ACTIVE_QUEST : null
  const handleVariantChange = useCallback((v: SidebarVariant) => setVariant(v), [])

  return (
    <div style={{ height: '100vh', display: 'flex', background: 'var(--color-bg)', fontFamily: 'var(--font-sans)' }}>
      {/* Fake sidebar */}
      <div style={{ width: 220, background: 'var(--color-bg-subtle)', borderRight: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '12px 10px', borderBottom: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text)' }}>Shopfloor</div>
          <div style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>shopfloor-app</div>
        </div>
        {variant === 'A' && <SidebarVariantA quest={quest} />}
        {variant === 'B' && <SidebarVariantB quest={quest} />}
        {variant === 'C' && <SidebarVariantC quest={quest} />}
        <div style={{ padding: '4px 10px', display: 'flex', flexDirection: 'column', gap: 1, marginTop: 8 }}>
          {['Pipelines', 'Runs', 'Settings'].map(item => (
            <div key={item} style={{ padding: '7px 8px', fontSize: 13, color: 'var(--color-text-muted)', borderRadius: 6, cursor: 'pointer' }}
              onMouseEnter={e => (e.currentTarget.style.background = 'var(--color-bg-raised)')}
              onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
            >{item}</div>
          ))}
        </div>
      </div>

      {/* Main area */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
        <div style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>Sidebar Quest Indicator Prototype</div>
        <button onClick={() => setActive(a => !a)} style={{
          fontSize: 12, padding: '6px 14px', borderRadius: 6, cursor: 'pointer',
          background: 'var(--color-bg-raised)', border: '1px solid var(--color-border)',
          color: 'var(--color-text-muted)',
        }}>
          Toggle: {active ? 'Has Quest → No Quest' : 'No Quest → Has Quest'}
        </button>
      </div>

      <VariantSwitcher current={variant} labels={SIDEBAR_LABELS} onChange={handleVariantChange} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

const meta: Meta = {
  title: 'Factory Game/Quest Board',
  parameters: { layout: 'fullscreen', themes: { themeOverride: 'dark' } },
}

export default meta
type Story = StoryObj

// ---------------------------------------------------------------------------
// SET A — Board stories
// ---------------------------------------------------------------------------

export const QuestBoardA: Story = {
  name: 'Board — A: Dense List',
  render: () => <QuestBoardPrototype initialVariant="A" initialState="full" />,
}

export const QuestBoardB: Story = {
  name: 'Board — B: Card Grid',
  render: () => <QuestBoardPrototype initialVariant="B" initialState="full" />,
}

export const QuestBoardC: Story = {
  name: 'Board — C: Kanban Swimlanes',
  render: () => <QuestBoardPrototype initialVariant="C" initialState="full" />,
}

// ---------------------------------------------------------------------------
// SET B — Sidebar Indicator stories
// ---------------------------------------------------------------------------

export const SidebarIndicatorA: Story = {
  name: 'Sidebar — A: Text + Fill Bar',
  render: () => <SidebarIndicatorPrototype initialVariant="A" hasQuest={true} />,
}

export const SidebarIndicatorB: Story = {
  name: 'Sidebar — B: Pill Badge',
  render: () => <SidebarIndicatorPrototype initialVariant="B" hasQuest={true} />,
}

export const SidebarIndicatorC: Story = {
  name: 'Sidebar — C: Mini Card',
  render: () => <SidebarIndicatorPrototype initialVariant="C" hasQuest={true} />,
}
