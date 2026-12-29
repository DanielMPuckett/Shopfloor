import type { Meta, StoryObj } from '@storybook/react-vite'
import React from 'react'
import { TaskSubmitForm } from '@components/TaskSubmitForm'

// ---------------------------------------------------------------------------
// Minimal 1×1 pixel data URLs for thumbnail previews in stories
// ---------------------------------------------------------------------------

const RED_PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwADhQGAWjR9awAAAABJRU5ErkJggg=='
const GREEN_PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const BLUE_PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const YELLOW_PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI6QAAAABJRU5ErkJggg=='
const PURPLE_PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYGD4z8BQDwADhQGAWjR9awAAAABJRU5ErkJggg=='

// ---------------------------------------------------------------------------
// Mock window.shopfloor decorator
// ---------------------------------------------------------------------------

type Listener = (event: unknown, ...args: unknown[]) => void

function withMockShopfloor(overrides: {
  tasksCreate?: (
    projectId: string,
    input: { title: string; description: string; images?: Array<{ name: string; dataUrl: string }> }
  ) => Promise<unknown>
} = {}) {
  return function MockDecorator(Story: React.ComponentType): React.JSX.Element {
    React.useEffect(() => {
      const original = (window as Window & { shopfloor?: unknown }).shopfloor

      const mockIpcRenderer = {
        on: (_channel: string, _listener: Listener): (() => void) => () => undefined,
        once: (_channel: string, _listener: Listener): (() => void) => () => undefined,
        removeAllListeners: (_channel: string): void => undefined,
        send: (): void => undefined,
        invoke: async (): Promise<undefined> => undefined
      }

      const w = window as unknown as { electron?: unknown; shopfloor?: unknown }
      w.electron = {
        ipcRenderer: mockIpcRenderer,
        process: { versions: {} }
      }

      const now = Date.now()
      w.shopfloor = {
        projects: {
          register: async (path: string) => ({ id: 'p1', name: 'Demo', path, createdAt: now, updatedAt: now }),
          list: async () => [],
          openDialog: async () => null,
          getFacts: async () => ({ hasPipelines: false, testCommand: 'npm test', hasRemote: true }),
          createYaml: async () => undefined
        },
        tasks: {
          create:
            overrides.tasksCreate ??
            (async (_pid: string, input: { title: string; description: string }) => ({
              id: `task-${Date.now()}`,
              projectId: 'proj-1',
              title: input.title,
              description: input.description,
              status: 'waiting' as const,
              createdAt: now,
              updatedAt: now
            })),
          list: async () => []
        },
        runs: {
          submit: async () => ({ runId: `run-${Date.now()}` }),
          get: async () => null
        },
        settings: {
          setTheme: async () => undefined,
          getTheme: async () => 'system' as const
        },
        providers: {
          ping: async () => true,
          listModels: async () => []
        },
        worktrees: {
          listSessions: async () => [],
          cleanupOrphans: async () => undefined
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
// Wrapper for consistent sizing
// ---------------------------------------------------------------------------

function FormWrapper({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div
      style={{
        width: '360px',
        maxWidth: '100%',
        backgroundColor: 'var(--color-bg)',
        border: '1px solid var(--color-border)',
        borderRadius: '0.5rem',
        overflow: 'hidden'
      }}
    >
      {children}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

const meta: Meta<typeof TaskSubmitForm> = {
  title: 'Tasks/TaskInput',
  component: TaskSubmitForm,
  parameters: {
    layout: 'centered'
  },
  decorators: [
    (Story) => (
      <div style={{ padding: '1rem', backgroundColor: 'var(--color-bg)', minHeight: '100vh' }}>
        <FormWrapper>
          <Story />
        </FormWrapper>
      </div>
    )
  ]
}

export default meta
type Story = StoryObj<typeof TaskSubmitForm>

// ---------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------

export const Empty: Story = {
  name: 'Empty',
  decorators: [withMockShopfloor()],
  args: { projectId: 'proj-1' }
}

export const EmptyDark: Story = {
  name: 'Empty (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [withMockShopfloor()],
  args: { projectId: 'proj-1' }
}

export const WithText: Story = {
  name: 'WithText',
  decorators: [withMockShopfloor()],
  // Note: controlled state is set via play interaction; for a simple story we
  // demonstrate the form shell — text must be typed in the interactive canvas.
  args: { projectId: 'proj-1' }
}

export const WithTextDark: Story = {
  name: 'WithText (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [withMockShopfloor()],
  args: { projectId: 'proj-1' }
}

export const WithImages: Story = {
  name: 'WithImages (2 attached)',
  decorators: [withMockShopfloor()],
  args: {
    projectId: 'proj-1',
    initialImages: [
      { name: 'screenshot-1.png', dataUrl: RED_PX },
      { name: 'screenshot-2.png', dataUrl: GREEN_PX }
    ]
  }
}

export const WithImagesDark: Story = {
  name: 'WithImages (2 attached, dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [withMockShopfloor()],
  args: {
    projectId: 'proj-1',
    initialImages: [
      { name: 'screenshot-1.png', dataUrl: RED_PX },
      { name: 'screenshot-2.png', dataUrl: GREEN_PX }
    ]
  }
}

export const AtImageLimit: Story = {
  name: 'AtImageLimit (5 attached)',
  decorators: [withMockShopfloor()],
  args: {
    projectId: 'proj-1',
    initialImages: [
      { name: 'image-1.png', dataUrl: RED_PX },
      { name: 'image-2.png', dataUrl: GREEN_PX },
      { name: 'image-3.png', dataUrl: BLUE_PX },
      { name: 'image-4.png', dataUrl: YELLOW_PX },
      { name: 'image-5.png', dataUrl: PURPLE_PX }
    ]
  }
}

export const AtImageLimitDark: Story = {
  name: 'AtImageLimit (5 attached, dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [withMockShopfloor()],
  args: {
    projectId: 'proj-1',
    initialImages: [
      { name: 'image-1.png', dataUrl: RED_PX },
      { name: 'image-2.png', dataUrl: GREEN_PX },
      { name: 'image-3.png', dataUrl: BLUE_PX },
      { name: 'image-4.png', dataUrl: YELLOW_PX },
      { name: 'image-5.png', dataUrl: PURPLE_PX }
    ]
  }
}

export const Submitting: Story = {
  name: 'Submitting',
  decorators: [
    withMockShopfloor({
      tasksCreate: () => new Promise(() => { /* never resolves — keeps spinner visible */ })
    })
  ],
  args: { projectId: 'proj-1' }
}

export const SubmittingDark: Story = {
  name: 'Submitting (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [
    withMockShopfloor({
      tasksCreate: () => new Promise(() => { /* never resolves — keeps spinner visible */ })
    })
  ],
  args: { projectId: 'proj-1' }
}

// ---------------------------------------------------------------------------
// Viewport stories
// ---------------------------------------------------------------------------

export const Viewport375: Story = {
  name: 'Viewport — 375px',

  parameters: {
    layout: 'fullscreen'
  },

  decorators: [withMockShopfloor()],

  render: () => (
    <div style={{ backgroundColor: 'var(--color-bg)', padding: '1rem', minHeight: '100vh' }}>
      <TaskSubmitForm projectId="proj-1" />
    </div>
  ),

  globals: {
    viewport: {
      value: 'mobile',
      isRotated: false
    }
  }
}

export const Viewport768: Story = {
  name: 'Viewport — 768px',

  parameters: {
    layout: 'fullscreen'
  },

  decorators: [withMockShopfloor()],

  render: () => (
    <div style={{ backgroundColor: 'var(--color-bg)', padding: '1rem', maxWidth: '400px', minHeight: '100vh' }}>
      <TaskSubmitForm projectId="proj-1" />
    </div>
  ),

  globals: {
    viewport: {
      value: 'tablet',
      isRotated: false
    }
  }
}

export const Viewport1280: Story = {
  name: 'Viewport — 1280px',

  parameters: {
    layout: 'fullscreen'
  },

  decorators: [withMockShopfloor()],

  render: () => (
    <div style={{ backgroundColor: 'var(--color-bg)', padding: '1rem', maxWidth: '400px', minHeight: '100vh' }}>
      <TaskSubmitForm projectId="proj-1" />
    </div>
  ),

  globals: {
    viewport: {
      value: 'compact',
      isRotated: false
    }
  }
}

export const Viewport1440: Story = {
  name: 'Viewport — 1440px',

  parameters: {
    layout: 'fullscreen'
  },

  decorators: [withMockShopfloor()],

  render: () => (
    <div style={{ backgroundColor: 'var(--color-bg)', padding: '1rem', maxWidth: '400px', minHeight: '100vh' }}>
      <TaskSubmitForm projectId="proj-1" />
    </div>
  ),

  globals: {
    viewport: {
      value: 'standard',
      isRotated: false
    }
  }
}

export const Viewport1920: Story = {
  name: 'Viewport — 1920px',

  parameters: {
    layout: 'fullscreen'
  },

  decorators: [withMockShopfloor()],

  render: () => (
    <div style={{ backgroundColor: 'var(--color-bg)', padding: '1rem', maxWidth: '400px', minHeight: '100vh' }}>
      <TaskSubmitForm projectId="proj-1" />
    </div>
  ),

  globals: {
    viewport: {
      value: 'wide',
      isRotated: false
    }
  }
}
