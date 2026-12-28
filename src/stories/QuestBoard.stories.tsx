/**
 * Factory Game / Quest Board — approved production stories
 *
 * Board layout: Variant C (Kanban Swimlanes) — approved 2026-12-22
 * Sidebar indicator: Variant A (Text + Fill Bar) — approved 2026-12-22
 */

import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'

// ---------------------------------------------------------------------------
// Mock data (kept as reference for QA and future stories)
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

const MOCK_QUESTS: Quest[] = [
  { id: 'q1', title: 'Implement Auth Middleware', description: 'Add JWT validation to all protected routes. Ensure token refresh works correctly.', status: 'backlog', xp: 150, runsSucceeded: 0, runsTotal: 0 },
  { id: 'q2', title: 'Migrate Legacy API', description: 'Port REST endpoints to new service layer. Update all callers.', status: 'backlog', xp: 200, runsSucceeded: 0, runsTotal: 0 },
  { id: 'q3', title: 'Add E2E Test Suite', description: 'Cover critical user flows with Playwright tests.', status: 'backlog', xp: 120, runsSucceeded: 2, runsTotal: 5 },
  { id: 'q4', title: 'Optimize DB Queries', description: 'Profile and add indexes for N+1 patterns in the pipeline runner.', status: 'backlog', xp: 90, runsSucceeded: 0, runsTotal: 0 },
  { id: 'q5', title: 'Refactor Provider Layer', description: 'Extract Ollama-specific logic into a proper provider adapter.', status: 'active', xp: 175, runsSucceeded: 8, runsTotal: 10 },
  { id: 'q6', title: 'Fix Token Hardcode', description: 'Replace hardcoded Ollama provider in runner.ts with dynamic routing.', status: 'cleared', xp: 80, runsSucceeded: 3, runsTotal: 3 },
  { id: 'q7', title: 'Dark Mode Polish', description: 'Audit all components for hover-direction bugs on dark surfaces.', status: 'cleared', xp: 60, runsSucceeded: 2, runsTotal: 2 },
]

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function ProgressBar({ succeeded, total }: { succeeded: number; total: number }): React.JSX.Element {
  if (total === 0) return <div style={{ height: 3, background: 'var(--color-border)', borderRadius: 999 }} />
  const pct = (succeeded / total) * 100
  return (
    <div style={{ height: 3, background: 'var(--color-border)', borderRadius: 999, overflow: 'hidden' }}>
      <div style={{ height: '100%', width: `${pct}%`, background: pct === 100 ? 'var(--color-success)' : 'var(--color-accent)', borderRadius: 999, transition: 'width 0.3s' }} />
    </div>
  )
}

function XPBadge({ xp }: { xp: number }): React.JSX.Element {
  return (
    <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 999, background: 'rgba(99,102,241,0.15)', color: 'var(--color-accent)' }}>
      +{xp} XP
    </span>
  )
}

// ---------------------------------------------------------------------------
// Variant C — Kanban Swimlanes (APPROVED)
// ---------------------------------------------------------------------------

function SwimlaneColumn({ title, quests, status, isActive }: { title: string; quests: Quest[]; status: QuestStatus; isActive?: boolean }): React.JSX.Element {
  const totalXP = quests.reduce((s, q) => s + q.xp, 0)
  const emptyMessages: Record<QuestStatus, string> = {
    backlog: 'No production orders queued',
    active: 'Factory floor is idle',
    cleared: 'No completed missions yet',
  }
  return (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', background: isActive ? 'rgba(99,102,241,0.04)' : 'transparent', borderRadius: 10, border: isActive ? '1px solid rgba(99,102,241,0.2)' : '1px solid transparent' }}>
      <div style={{ padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', color: isActive ? 'var(--color-accent)' : 'var(--color-text-muted)' }}>{title}</span>
          <span style={{ fontSize: 11, background: isActive ? 'rgba(99,102,241,0.15)' : 'var(--color-bg-raised)', color: isActive ? 'var(--color-accent)' : 'var(--color-text-faint)', padding: '1px 7px', borderRadius: 999 }}>{quests.length}</span>
        </div>
        {totalXP > 0 && <span style={{ fontSize: 10, color: 'var(--color-text-faint)' }}>⚡ {totalXP} XP</span>}
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {quests.length === 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '32px 16px', color: 'var(--color-text-faint)', textAlign: 'center' }}>
            <div style={{ fontSize: 24, marginBottom: 8 }}>{status === 'active' ? '⚙️' : status === 'cleared' ? '✓' : '📋'}</div>
            <div style={{ fontSize: 12 }}>{emptyMessages[status]}</div>
          </div>
        )}
        {quests.map((q) => (
          <div key={q.id} style={{ background: 'var(--color-bg-raised)', border: '1px solid var(--color-border)', borderRadius: 8, padding: '10px 12px', cursor: 'grab' }}>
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

function QuestBoardKanban({ quests }: { quests: Quest[] }): React.JSX.Element {
  const backlog = quests.filter(q => q.status === 'backlog')
  const active = quests.filter(q => q.status === 'active')
  const cleared = quests.filter(q => q.status === 'cleared')
  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--color-bg)', fontFamily: 'var(--font-sans)' }}>
      <div style={{ padding: '12px 20px', borderBottom: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h1 style={{ fontSize: 15, fontWeight: 700, color: 'var(--color-text)', margin: 0 }}>Production Orders</h1>
          <p style={{ fontSize: 12, color: 'var(--color-text-muted)', margin: 0 }}>{quests.length} quests</p>
        </div>
      </div>
      <div style={{ flex: 1, display: 'flex', gap: 12, padding: 16, background: 'var(--color-bg)', overflow: 'hidden' }}>
        <SwimlaneColumn title="BACKLOG" quests={backlog} status="backlog" />
        <SwimlaneColumn title="ACTIVE" quests={active} status="active" isActive />
        <SwimlaneColumn title="CLEARED" quests={cleared} status="cleared" />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Variant A — Sidebar Text + Fill Bar indicator (APPROVED)
// ---------------------------------------------------------------------------

function SidebarQuestIndicatorA({ quest }: { quest: Quest | null }): React.JSX.Element {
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

function SidebarIndicatorStory({ hasQuest }: { hasQuest: boolean }): React.JSX.Element {
  const quest = hasQuest ? MOCK_QUESTS.find(q => q.status === 'active') ?? null : null
  return (
    <div style={{ height: '100vh', display: 'flex', background: 'var(--color-bg)', fontFamily: 'var(--font-sans)' }}>
      <div style={{ width: 220, background: 'var(--color-bg-subtle)', borderRight: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '12px 10px', borderBottom: '1px solid var(--color-border)' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-text)' }}>Shopfloor</div>
          <div style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>shopfloor-app</div>
        </div>
        <div style={{ borderBottom: '1px solid var(--color-border)' }}>
          <SidebarQuestIndicatorA quest={quest} />
        </div>
        <div style={{ padding: '4px 10px', display: 'flex', flexDirection: 'column', gap: 1, marginTop: 8 }}>
          {['Pipelines', 'Runs', 'Settings'].map(item => (
            <div key={item} style={{ padding: '7px 8px', fontSize: 13, color: 'var(--color-text-muted)', borderRadius: 6 }}>{item}</div>
          ))}
        </div>
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ fontSize: 13, color: 'var(--color-text-muted)' }}>Sidebar Quest Indicator — Variant A: Text + Fill Bar</div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Meta + stories
// ---------------------------------------------------------------------------

const meta: Meta = {
  // Drawn by hand before the component existed, so Claude must not copy it
  tags: ['!manifest'],
  title: 'Factory Game/Quest Board',
  parameters: { layout: 'fullscreen', themes: { themeOverride: 'dark' } },
}

export default meta
type Story = StoryObj

export const KanbanFull: Story = {
  name: 'Board — Kanban (full)',
  render: () => <QuestBoardKanban quests={MOCK_QUESTS} />,
}

export const KanbanEmpty: Story = {
  name: 'Board — Kanban (empty)',
  render: () => <QuestBoardKanban quests={[]} />,
}

export const SidebarWithQuest: Story = {
  name: 'Sidebar — Active quest',
  render: () => <SidebarIndicatorStory hasQuest={true} />,
}

export const SidebarNoQuest: Story = {
  name: 'Sidebar — No active quest',
  render: () => <SidebarIndicatorStory hasQuest={false} />,
}
