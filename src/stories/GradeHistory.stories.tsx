/**
 * Self-Improvement / Grade History — working-surface implementation (S11/S12).
 * Full visual design pass is explicitly deferred to a later cycle.
 */

import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { GradeHistory } from '@pages/GradeHistory'
import { useAppStore } from '@stores/appStore'
import type { Project, DimensionGradeHistory, ImprovementNotification } from '@shared/ipc-types'

const now = Date.now()

const sampleProject: Project = {
  id: 'proj-1',
  name: 'Alpha Service',
  path: '/home/user/alpha-service',
  createdAt: now,
  updatedAt: now
}

function setupMocks(history: DimensionGradeHistory[], notifications: ImprovementNotification[]): void {
  if (window.shopfloor == null) (window as unknown as Record<string, unknown>).shopfloor = {}
  const sf = window.shopfloor as Record<string, unknown>
  sf.grading = { ...(sf.grading as object), getHistory: async () => history }
  sf.improvement = {
    listNotifications: async () => notifications,
    dismissNotification: async () => {},
    onNotificationCreated: () => () => {}
  }
  // M5-10: RewriteSkillProposalsPanel (rendered unconditionally by
  // GradeHistory) calls these on mount — stub so every story here still
  // renders without crashing. No story simulates a pending proposal today.
  sf.rewriteSkillProposals = {
    list: async () => [],
    approve: async () => {
      throw new Error('not used in this story')
    },
    reject: async () => {
      throw new Error('not used in this story')
    },
    onCreated: () => () => {}
  }
}

interface StoryProps {
  history: DimensionGradeHistory[]
  notifications: ImprovementNotification[]
}

function GradeHistoryStory({ history, notifications }: StoryProps): React.JSX.Element {
  const setProjects = useAppStore((s) => s.setProjects)

  // The page subscribes in its own effect, which runs before this one, so the
  // mocks have to be in place before the first render.
  React.useState(() => setupMocks(history, notifications))

  React.useEffect(() => {
    setProjects([sampleProject])
  }, [setProjects])

  return (
    <MemoryRouter initialEntries={[`/projects/${sampleProject.id}/improvement`]}>
      <Routes>
        <Route path="projects/:id/improvement" element={<GradeHistory />} />
      </Routes>
    </MemoryRouter>
  )
}

const meta: Meta<StoryProps> = {
  title: 'Pages/GradeHistory',
  component: GradeHistoryStory,
  parameters: { layout: 'fullscreen' }
}

export default meta
type Story = StoryObj<typeof meta>

// ── States ──────────────────────────────────────────────────────

export const Empty: Story = {
  name: 'No runs graded yet',
  args: { history: [], notifications: [] }
}

export const SingleRun: Story = {
  name: 'Single graded run',
  args: {
    history: [
      { dimension: 'spec_adherence', points: [{ runId: 'run-1', grade: 'B', createdAt: now }] },
      { dimension: 'code_quality', points: [{ runId: 'run-1', grade: 'A', createdAt: now }] }
    ],
    notifications: []
  }
}

export const MultiRunTrend: Story = {
  name: 'Multi-run trend',
  args: {
    history: [
      {
        dimension: 'spec_adherence',
        points: [
          { runId: 'run-1', grade: 'D', createdAt: now - 4 * 86_400_000 },
          { runId: 'run-2', grade: 'C', createdAt: now - 3 * 86_400_000 },
          { runId: 'run-3', grade: 'C', createdAt: now - 2 * 86_400_000 },
          { runId: 'run-4', grade: 'B', createdAt: now - 1 * 86_400_000 },
          { runId: 'run-5', grade: 'A', createdAt: now }
        ]
      },
      {
        dimension: 'code_quality',
        points: [
          { runId: 'run-1', grade: 'A', createdAt: now - 4 * 86_400_000 },
          { runId: 'run-2', grade: 'B', createdAt: now - 3 * 86_400_000 },
          { runId: 'run-3', grade: 'A', createdAt: now - 2 * 86_400_000 },
          { runId: 'run-4', grade: 'A', createdAt: now - 1 * 86_400_000 },
          { runId: 'run-5', grade: 'B', createdAt: now }
        ]
      }
    ],
    notifications: [
      {
        id: 'notif-1',
        runId: 'run-1',
        dimension: 'spec_adherence',
        grade: 'D',
        suggestedAction: 'Dimension "spec_adherence" graded D: missed two acceptance criteria.',
        createdAt: now - 4 * 86_400_000
      }
    ]
  }
}
