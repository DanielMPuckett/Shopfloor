import React from 'react'
import type { Meta, StoryObj } from '@storybook/react'
import { Sidebar } from '@components/Sidebar'
import type { Project } from '@shared/ipc-types'

const now = Date.now()

const sampleProjects: Project[] = [
  { id: 'proj-1', name: 'Alpha Service', path: '/home/user/alpha-service', createdAt: now, updatedAt: now },
  { id: 'proj-2', name: 'Beta Frontend', path: '/home/user/beta-frontend', createdAt: now, updatedAt: now },
  { id: 'proj-3', name: 'Gamma API', path: '/home/user/gamma-api', createdAt: now, updatedAt: now },
  { id: 'proj-4', name: 'Delta DB Migrations', path: '/home/user/delta-db', createdAt: now, updatedAt: now },
  { id: 'proj-5', name: 'Epsilon Worker', path: '/home/user/epsilon-worker', createdAt: now, updatedAt: now }
]

const meta: Meta<typeof Sidebar> = {
  title: 'Shell/Sidebar',
  component: Sidebar,
  parameters: {
    layout: 'fullscreen'
  },
  decorators: [
    (Story) => (
      <div style={{ display: 'flex', height: '100vh' }}>
        <Story />
        <main style={{ flex: 1, padding: '1rem', backgroundColor: 'var(--color-bg)', color: 'var(--color-text)' }}>
          Main content area
        </main>
      </div>
    )
  ],
  argTypes: {
    compact: { control: 'boolean' },
    theme: { control: 'select', options: ['light', 'dark'] },
    activeProjectId: { control: 'select', options: [null, 'proj-1', 'proj-2', 'proj-3'] }
  }
}

export default meta
type Story = StoryObj<typeof meta>

// ── Expanded sidebar ──────────────────────────────────────────────

export const Expanded: Story = {
  args: {
    projects: sampleProjects,
    activeProjectId: 'proj-1',
    compact: false,
    theme: 'light',
    onThemeToggle: () => {},
    onProjectClick: () => {}
  }
}

export const ExpandedDark: Story = {
  name: 'Expanded (Dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  args: {
    ...Expanded.args,
    theme: 'dark'
  }
}

// ── Compact / icon-only sidebar ───────────────────────────────────

export const Compact: Story = {
  parameters: { viewport: { defaultViewport: 'compact' } },
  args: {
    projects: sampleProjects,
    activeProjectId: 'proj-2',
    compact: true,
    theme: 'light',
    onThemeToggle: () => {},
    onProjectClick: () => {}
  }
}

export const CompactDark: Story = {
  name: 'Compact (Dark)',
  parameters: {
    viewport: { defaultViewport: 'compact' },
    themes: { themeOverride: 'dark' }
  },
  args: {
    ...Compact.args,
    theme: 'dark'
  }
}

// ── Empty state ───────────────────────────────────────────────────

export const NoProjects: Story = {
  name: 'No Projects',
  args: {
    projects: [],
    activeProjectId: null,
    compact: false,
    theme: 'light',
    onThemeToggle: () => {},
    onProjectClick: () => {}
  }
}

export const NoProjectsCompact: Story = {
  name: 'No Projects (Compact)',
  args: {
    projects: [],
    activeProjectId: null,
    compact: true,
    theme: 'light',
    onThemeToggle: () => {},
    onProjectClick: () => {}
  }
}

// ── Active project highlighted ────────────────────────────────────

export const ActiveHighlighted: Story = {
  name: 'Active Project Highlighted',
  args: {
    projects: sampleProjects,
    activeProjectId: 'proj-3',
    compact: false,
    theme: 'light',
    onThemeToggle: () => {},
    onProjectClick: () => {}
  }
}

// ── Viewports ─────────────────────────────────────────────────────

export const Mobile: Story = {
  parameters: { viewport: { defaultViewport: 'mobile' } },
  args: {
    projects: sampleProjects,
    activeProjectId: 'proj-1',
    compact: true,
    theme: 'light',
    onThemeToggle: () => {},
    onProjectClick: () => {}
  }
}

export const Tablet: Story = {
  parameters: { viewport: { defaultViewport: 'tablet' } },
  args: {
    ...Expanded.args
  }
}

export const Standard: Story = {
  parameters: { viewport: { defaultViewport: 'standard' } },
  args: {
    ...Expanded.args
  }
}

export const Wide: Story = {
  parameters: { viewport: { defaultViewport: 'wide' } },
  args: {
    ...Expanded.args
  }
}
