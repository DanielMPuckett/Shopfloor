import type { Meta, StoryObj } from '@storybook/react-vite'
import React from 'react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { AppShell } from '@components/AppShell'
import { useAppStore } from '@stores/appStore'
import type { Project } from '@shared/ipc-types'

const now = Date.now()

const sampleProjects: Project[] = [
  { id: 'proj-1', name: 'Alpha Service', path: '/home/user/alpha-service', createdAt: now, updatedAt: now },
  { id: 'proj-2', name: 'Beta Frontend', path: '/home/user/beta-frontend', createdAt: now, updatedAt: now },
  { id: 'proj-3', name: 'Gamma API', path: '/home/user/gamma-api', createdAt: now, updatedAt: now },
  { id: 'proj-4', name: 'Delta DB Migrations', path: '/home/user/delta-db', createdAt: now, updatedAt: now },
  { id: 'proj-5', name: 'Epsilon Worker', path: '/home/user/epsilon-worker', createdAt: now, updatedAt: now }
]

// Storybook decorator that pre-populates the Zustand store
interface StoreInitProps {
  projects: Project[]
  activeProjectId?: string | null
  children: React.ReactNode
}

function StoreInit({ projects, activeProjectId = null, children }: StoreInitProps): React.JSX.Element {
  const setProjects = useAppStore((s) => s.setProjects)
  const setActiveProjectId = useAppStore((s) => s.setActiveProjectId)

  React.useEffect(() => {
    setProjects(projects)
    setActiveProjectId(activeProjectId)
  }, [projects, activeProjectId, setProjects, setActiveProjectId])

  return <>{children}</>
}

// AppShell needs a router context — use MemoryRouter in stories
interface AppShellStoryProps {
  projects: Project[]
  initialPath?: string
}

function AppShellStory({ projects, initialPath = '/' }: AppShellStoryProps): React.JSX.Element {
  return (
    <StoreInit projects={projects}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<div style={{ padding: '2rem', color: 'var(--color-text)' }}>Home / empty state</div>} />
            <Route path="projects/:id/tasks" element={
              <div style={{ padding: '2rem', color: 'var(--color-text)' }}>
                <h2 style={{ fontSize: '1.25rem', fontWeight: 600 }}>Tasks Page</h2>
              </div>
            } />
            <Route path="*" element={<div style={{ padding: '2rem', color: 'var(--color-text-muted)' }}>Not found</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </StoreInit>
  )
}

const meta: Meta<AppShellStoryProps> = {
  title: 'Shell/AppShell',
  component: AppShellStory,
  parameters: {
    layout: 'fullscreen'
  },
  decorators: [
    (Story) => (
      <div style={{ height: '100vh' }}>
        <Story />
      </div>
    )
  ]
}

export default meta
type Story = StoryObj<typeof meta>

// ── Project states ────────────────────────────────────────────────

export const NoProjects: Story = {
  name: '0 Projects',
  args: {
    projects: [],
    initialPath: '/'
  }
}

export const OneProject: Story = {
  name: '1 Project',
  args: {
    projects: [sampleProjects[0]],
    initialPath: '/projects/proj-1/tasks'
  }
}

export const FiveProjects: Story = {
  name: '5 Projects',
  args: {
    projects: sampleProjects,
    initialPath: '/'
  }
}

export const ActiveProjectHighlighted: Story = {
  name: 'Active Project Highlighted',
  args: {
    projects: sampleProjects,
    initialPath: '/projects/proj-2/tasks'
  }
}

// ── Light / dark ──────────────────────────────────────────────────

export const LightTheme: Story = {
  name: '5 Projects — Light',
  args: {
    projects: sampleProjects,
    initialPath: '/'
  }
}

export const DarkTheme: Story = {
  name: '5 Projects — Dark',
  parameters: { themes: { themeOverride: 'dark' } },
  args: {
    projects: sampleProjects,
    initialPath: '/'
  }
}

// ── Compact vs expanded at 1280px ─────────────────────────────────

export const CompactAt1280: Story = {
  name: 'Compact (1280px)',
  args: {
    projects: sampleProjects,
    initialPath: '/projects/proj-1/tasks'
  },
  globals: {
    viewport: {
      value: 'compact',
      isRotated: false
    }
  }
}

export const ExpandedAt1440: Story = {
  name: 'Standard (1440px)',
  args: {
    projects: sampleProjects,
    initialPath: '/projects/proj-1/tasks'
  },
  globals: {
    viewport: {
      value: 'standard',
      isRotated: false
    }
  }
}

// ── Other viewports ───────────────────────────────────────────────

export const Mobile375: Story = {
  name: 'Mobile (375px)',
  args: {
    projects: sampleProjects,
    initialPath: '/'
  },
  globals: {
    viewport: {
      value: 'mobile',
      isRotated: false
    }
  }
}

export const Tablet768: Story = {
  name: 'Tablet (768px)',
  args: {
    projects: sampleProjects,
    initialPath: '/'
  },
  globals: {
    viewport: {
      value: 'tablet',
      isRotated: false
    }
  }
}

export const Wide1920: Story = {
  name: 'Wide (1920px)',
  args: {
    projects: sampleProjects,
    initialPath: '/'
  },
  globals: {
    viewport: {
      value: 'wide',
      isRotated: false
    }
  }
}
