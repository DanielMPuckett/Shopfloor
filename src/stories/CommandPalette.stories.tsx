import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { CommandPalette } from '@components/CommandPalette'
import type { Project } from '@shared/ipc-types'

const now = Date.now()

const sampleProjects: Project[] = [
  { id: 'proj-1', name: 'Alpha Service', path: '/home/user/alpha-service', createdAt: now, updatedAt: now },
  { id: 'proj-2', name: 'Beta Frontend', path: '/home/user/beta-frontend', createdAt: now, updatedAt: now },
  { id: 'proj-3', name: 'Gamma API', path: '/home/user/gamma-api', createdAt: now, updatedAt: now }
]

const meta: Meta<typeof CommandPalette> = {
  title: 'Shell/CommandPalette',
  component: CommandPalette,
  parameters: {
    layout: 'fullscreen'
  },
  decorators: [
    (Story) => (
      <div
        style={{
          height: '100vh',
          backgroundColor: 'var(--color-bg)',
          color: 'var(--color-text)',
          position: 'relative'
        }}
      >
        <div style={{ padding: '2rem', opacity: 0.3 }}>Background content</div>
        <Story />
      </div>
    )
  ],
  argTypes: {
    open: { control: 'boolean' },
    loading: { control: 'boolean' }
  }
}

export default meta
type Story = StoryObj<typeof meta>

// ── Open with results ─────────────────────────────────────────────

export const WithResults: Story = {
  name: '3 Results',
  args: {
    projects: sampleProjects,
    open: true,
    loading: false,
    onClose: () => {},
    onProjectSelect: () => {}
  }
}

export const WithResultsDark: Story = {
  name: '3 Results (Dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  args: {
    ...WithResults.args
  }
}

// ── Empty (no projects) ───────────────────────────────────────────

export const Empty: Story = {
  args: {
    projects: [],
    open: true,
    loading: false,
    onClose: () => {},
    onProjectSelect: () => {}
  }
}

export const EmptyDark: Story = {
  name: 'Empty (Dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  args: {
    ...Empty.args
  }
}

// ── Loading ───────────────────────────────────────────────────────

export const Loading: Story = {
  args: {
    projects: [],
    open: true,
    loading: true,
    onClose: () => {},
    onProjectSelect: () => {}
  }
}

// ── Closed (default) ──────────────────────────────────────────────

export const Closed: Story = {
  args: {
    projects: sampleProjects,
    open: false,
    loading: false,
    onClose: () => {},
    onProjectSelect: () => {}
  }
}
