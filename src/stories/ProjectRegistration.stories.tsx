import type { Meta, StoryObj } from '@storybook/react-vite'
import React from 'react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { EmptyState } from '@pages/EmptyState'
import { ProjectSetupWizard } from '@components/ProjectSetupWizard'
import { useAppStore } from '@stores/appStore'
import type { Project } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// window.shopfloor mock decorator
// ---------------------------------------------------------------------------

const now = Date.now()

const mockProject: Project = {
  id: 'proj-1',
  name: 'my-project',
  path: '/home/user/my-project',
  createdAt: now,
  updatedAt: now
}

function withMockShopfloor(override?: Partial<typeof window.shopfloor.projects>) {
  return function MockShopfloorDecorator(Story: React.ComponentType): React.JSX.Element {
    React.useEffect(() => {
      const w = window as unknown as { shopfloor?: unknown }
      const original = w.shopfloor

      w.shopfloor = {
        projects: {
          register: async (path: string) => ({ ...mockProject, path }),
          list: async () => [],
          openDialog: async () => mockProject,
          clone: async () => mockProject,
          createPractice: async () => mockProject,
          createSample: async () => ({ project: mockProject, taskId: 't' }),
          createNew: async () => mockProject,
          getFacts: async () => ({ hasPipelines: false, testCommand: 'npm test', hasRemote: true }),
          createYaml: async () => undefined,
          ...override
        },
        tasks: {
          create: async () => ({
            id: 't1',
            projectId: 'proj-1',
            title: '',
            description: '',
            status: 'pending',
            createdAt: now,
            updatedAt: now
          }),
          list: async () => []
        },
        runs: {
          submit: async () => ({ runId: `run-${Date.now()}` }),
          get: async () => null
        },
        settings: {
          setTheme: async () => undefined,
          getTheme: async () => 'system' as const,
          // Already answered by default so WizardStep1/2/3 below land on
          // today's step 1 ("name") rather than the new experience step.
          setExperienceLevel: async () => undefined,
          getExperienceLevel: async () => 'familiar' as const
        },
        providers: {
          ping: async () => true,
          listModels: async () => []
        },
        worktrees: {
          listSessions: async () => [],
          cleanupOrphans: async () => undefined,
          getForRun: async () => null
        },
        pipeline: {
          load: async () => ({ projectName: '', pipelines: { default: { steps: [] } }, activePipeline: 'default' }),
          update: async () => undefined,
          resolveConflict: async () => undefined,
          onUpdated: () => () => undefined,
          onConflict: () => () => undefined
        }
      }

      return () => {
        ;(window as unknown as { shopfloor?: unknown }).shopfloor = original
      }
    }, [])

    return <Story />
  }
}

// ---------------------------------------------------------------------------
// Store initialiser
// ---------------------------------------------------------------------------

interface StoreInitProps {
  projects?: Project[]
  children: React.ReactNode
}

function StoreInit({ projects = [], children }: StoreInitProps): React.JSX.Element {
  const setProjects = useAppStore((s) => s.setProjects)

  React.useEffect(() => {
    setProjects(projects)
  }, [projects, setProjects])

  return <>{children}</>
}

// ---------------------------------------------------------------------------
// Wrapper for EmptyState (needs router context)
// ---------------------------------------------------------------------------

function EmptyStateWrapper({ projects = [] }: { projects?: Project[] }): React.JSX.Element {
  return (
    <StoreInit projects={projects}>
      <MemoryRouter>
        <Routes>
          <Route
            index
            element={
              <div style={{ height: '100vh', backgroundColor: 'var(--color-bg)' }}>
                <EmptyState />
              </div>
            }
          />
        </Routes>
      </MemoryRouter>
    </StoreInit>
  )
}

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

const meta: Meta = {
  title: 'Registration/ProjectRegistration',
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

// ---------------------------------------------------------------------------
// 1. Empty state — no projects
// ---------------------------------------------------------------------------

export const EmptyStateNoProjects: StoryObj = {
  name: 'Empty state — no projects',
  decorators: [withMockShopfloor({ openDialog: async () => null })],
  render: () => <EmptyStateWrapper projects={[]} />
}

export const EmptyStateNoProjectsDark: StoryObj = {
  name: 'Empty state — no projects (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [withMockShopfloor({ openDialog: async () => null })],
  render: () => <EmptyStateWrapper projects={[]} />
}

// ---------------------------------------------------------------------------
// 2. Wizard — step 1 (project name)
// ---------------------------------------------------------------------------

export const WizardStep1: StoryObj = {
  name: 'Setup Wizard — Step 1 (name)',
  render: () => (
    <div
      style={{ height: '100vh', backgroundColor: 'var(--color-bg)', position: 'relative' }}
    >
      <ProjectSetupWizard
        open
        projectPath="/home/user/my-awesome-project"
        onComplete={() => {}}
        onCancel={() => {}}
      />
    </div>
  )
}

export const WizardStep1Dark: StoryObj = {
  name: 'Setup Wizard — Step 1 (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  render: () => (
    <div
      style={{ height: '100vh', backgroundColor: 'var(--color-bg)', position: 'relative' }}
    >
      <ProjectSetupWizard
        open
        projectPath="/home/user/my-awesome-project"
        onComplete={() => {}}
        onCancel={() => {}}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// 3. Wizard — step 2 (max worktrees)
// ---------------------------------------------------------------------------

function WizardStep2Wrapper(): React.JSX.Element {
  const [open, setOpen] = React.useState(true)

  return (
    <div
      style={{ height: '100vh', backgroundColor: 'var(--color-bg)', position: 'relative' }}
    >
      <ProjectSetupWizard
        open={open}
        projectPath="/home/user/my-project"
        onComplete={() => setOpen(false)}
        onCancel={() => setOpen(false)}
      />
      {!open && (
        <button
          style={{ position: 'absolute', top: 16, left: 16 }}
          onClick={() => setOpen(true)}
        >
          Reopen
        </button>
      )}
    </div>
  )
}

export const WizardStep2: StoryObj = {
  name: 'Setup Wizard — Step 2 (max worktrees)',
  render: () => <WizardStep2Wrapper />
}

// ---------------------------------------------------------------------------
// 4. Wizard — step 3 (output mode)
// ---------------------------------------------------------------------------

export const WizardStep3: StoryObj = {
  name: 'Setup Wizard — Step 3 (output mode)',
  render: () => (
    <div
      style={{ height: '100vh', backgroundColor: 'var(--color-bg)', position: 'relative' }}
    >
      <ProjectSetupWizard
        open
        projectPath="/home/user/my-project"
        onComplete={() => {}}
        onCancel={() => {}}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// 5. Success state — project registered
// ---------------------------------------------------------------------------

const registeredProject: Project = {
  id: 'proj-reg-1',
  name: 'my-project',
  path: '/home/user/my-project',
  createdAt: now,
  updatedAt: now
}

export const SuccessState: StoryObj = {
  name: 'Success — project registered',
  decorators: [withMockShopfloor({ list: async () => [registeredProject] })],
  render: () => <EmptyStateWrapper projects={[registeredProject]} />
}

export const SuccessStateDark: StoryObj = {
  name: 'Success — project registered (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [withMockShopfloor({ list: async () => [registeredProject] })],
  render: () => <EmptyStateWrapper projects={[registeredProject]} />
}

// ---------------------------------------------------------------------------
// Viewports
// ---------------------------------------------------------------------------

export const Mobile375: StoryObj = {
  name: 'Empty state — 375px',
  decorators: [withMockShopfloor({ openDialog: async () => null })],
  render: () => <EmptyStateWrapper />,
  globals: {
    viewport: {
      value: 'mobile',
      isRotated: false
    }
  }
}

export const Tablet768: StoryObj = {
  name: 'Empty state — 768px',
  decorators: [withMockShopfloor({ openDialog: async () => null })],
  render: () => <EmptyStateWrapper />,
  globals: {
    viewport: {
      value: 'tablet',
      isRotated: false
    }
  }
}

export const Desktop1280: StoryObj = {
  name: 'Empty state — 1280px',
  decorators: [withMockShopfloor({ openDialog: async () => null })],
  render: () => <EmptyStateWrapper />,
  globals: {
    viewport: {
      value: 'compact',
      isRotated: false
    }
  }
}

export const Desktop1440: StoryObj = {
  name: 'Empty state — 1440px',
  decorators: [withMockShopfloor({ openDialog: async () => null })],
  render: () => <EmptyStateWrapper />,
  globals: {
    viewport: {
      value: 'standard',
      isRotated: false
    }
  }
}

export const Wide1920: StoryObj = {
  name: 'Empty state — 1920px',
  decorators: [withMockShopfloor({ openDialog: async () => null })],
  render: () => <EmptyStateWrapper />,
  globals: {
    viewport: {
      value: 'wide',
      isRotated: false
    }
  }
}
