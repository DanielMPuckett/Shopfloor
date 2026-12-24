import type { Meta, StoryObj } from '@storybook/react'
import React from 'react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { useAppStore } from '@stores/appStore'
import { BossFights } from '@pages/BossFights'
import type { Project, Boss } from '@shared/ipc-types'

const now = Date.now()

const sampleProject: Project = {
  id: 'proj-1',
  name: 'Alpha Service',
  path: '/home/user/alpha-service',
  createdAt: now,
  updatedAt: now
}

function boss(overrides: Partial<Boss>): Boss {
  return {
    id: 'boss-1',
    findingKey: 'src/a.ts::no-unused-vars',
    file: 'src/a.ts',
    rule: 'no-unused-vars',
    severity: 'error',
    sampleLine: 12,
    findingCount: 1,
    maxHp: 100,
    currentHp: 100,
    status: 'active',
    createdAt: now,
    defeatedAt: null,
    ...overrides
  }
}

const fewBosses: Boss[] = [
  boss({ id: 'b1', file: 'src/services/auth.ts', rule: 'no-unused-vars', severity: 'error', sampleLine: 42 }),
  boss({ id: 'b2', file: 'src/services/billing.ts', rule: 'no-explicit-any', severity: 'error', sampleLine: 7, findingCount: 3, maxHp: 300, currentHp: 300 }),
  boss({ id: 'b3', file: 'src/utils/format.ts', rule: 'no-console', severity: 'warning', sampleLine: 15, maxHp: 50, currentHp: 50 }),
  boss({ id: 'b4', file: 'src/utils/format.ts', rule: 'prefer-const', severity: 'warning', sampleLine: 3, findingCount: 2, maxHp: 100, currentHp: 100 }),
  boss({ id: 'b5', file: 'src/legacy/old.ts', rule: 'no-unused-vars', severity: 'error', status: 'defeated', defeatedAt: now })
]

const manyBosses: Boss[] = Array.from({ length: 30 }, (_, i) =>
  boss({
    id: `boss-${i}`,
    file: `src/module-${i}.ts`,
    rule: i % 2 === 0 ? 'no-unused-vars' : 'no-console',
    severity: i % 3 === 0 ? 'error' : 'warning',
    maxHp: i % 3 === 0 ? 100 : 50,
    currentHp: i % 3 === 0 ? 100 : 50
  })
)

function StoreInit({ children }: { children: React.ReactNode }): React.JSX.Element {
  const setProjects = useAppStore((s) => s.setProjects)
  React.useEffect(() => {
    setProjects([sampleProject])
  }, [setProjects])
  return <>{children}</>
}

function withMockBosses(list: () => Promise<Boss[]>) {
  return function MockBossesDecorator(Story: React.ComponentType): React.JSX.Element {
    React.useEffect(() => {
      const original = (window as Window & { shopfloor?: typeof window.shopfloor }).shopfloor
      ;(window as Window & { shopfloor?: typeof window.shopfloor }).shopfloor = {
        ...original,
        bosses: { list }
      } as typeof window.shopfloor

      return () => {
        ;(window as Window & { shopfloor?: typeof window.shopfloor }).shopfloor = original
      }
    }, [])

    return <Story />
  }
}

function BossFightsWrapper(): React.JSX.Element {
  return (
    <StoreInit>
      <MemoryRouter initialEntries={['/projects/proj-1/bosses']}>
        <Routes>
          <Route path="projects/:id/bosses" element={<BossFights />} />
        </Routes>
      </MemoryRouter>
    </StoreInit>
  )
}

const meta: Meta = {
  title: 'Gamification/BossFights',
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <div style={{ height: '100vh', backgroundColor: 'var(--color-bg)' }}>
        <Story />
      </div>
    )
  ]
}

export default meta

export const Empty: StoryObj = {
  name: 'No bosses active',
  decorators: [withMockBosses(async () => [])],
  render: () => <BossFightsWrapper />
}

export const ActiveGroupedBySeverity: StoryObj = {
  name: 'Active bosses, grouped by severity',
  decorators: [withMockBosses(async () => fewBosses)],
  render: () => <BossFightsWrapper />
}

export const LargeBacklogAggregateOverview: StoryObj = {
  name: 'Large backlog — aggregate overview',
  decorators: [withMockBosses(async () => manyBosses)],
  render: () => <BossFightsWrapper />
}
