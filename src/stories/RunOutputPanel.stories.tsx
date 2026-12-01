import type { Meta, StoryObj } from '@storybook/react'
import React from 'react'
import { RunOutput } from '@components/RunOutput'
import { IPC_CHANNELS } from '@shared/ipc-types'
import type { AgentMessage } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Listener = (event: unknown, ...args: unknown[]) => void

interface ReplayMessage {
  channel: string
  payload: unknown
  delayMs?: number
}

// ---------------------------------------------------------------------------
// Mock window.electron IPC decorator
// ---------------------------------------------------------------------------

function withMockElectron(options: { replayMessages?: ReplayMessage[] } = {}) {
  return function MockElectronDecorator(Story: React.ComponentType): React.JSX.Element {
    React.useEffect(() => {
      const listeners: Record<string, Listener[]> = {}

      const mockIpcRenderer = {
        on(channel: string, listener: Listener): () => void {
          listeners[channel] ??= []
          listeners[channel].push(listener)
          return (): void => {
            listeners[channel] = (listeners[channel] ?? []).filter((l) => l !== listener)
          }
        },
        once(channel: string, listener: Listener): () => void {
          const wrapper: Listener = (...args): void => {
            listener(...args)
            listeners[channel] = (listeners[channel] ?? []).filter((l) => l !== wrapper)
          }
          listeners[channel] ??= []
          listeners[channel].push(wrapper)
          return (): void => {
            listeners[channel] = (listeners[channel] ?? []).filter((l) => l !== wrapper)
          }
        },
        removeAllListeners: (channel: string): void => { delete listeners[channel] },
        send: (): void => undefined,
        invoke: async (): Promise<undefined> => undefined
      }

      const w = window as unknown as { electron?: unknown }
      const originalElectron = w.electron
      w.electron = {
        ipcRenderer: mockIpcRenderer,
        process: { versions: {} }
      }

      const timers: ReturnType<typeof setTimeout>[] = []
      if (options.replayMessages) {
        for (const { channel, payload, delayMs = 0 } of options.replayMessages) {
          const timer = setTimeout((): void => {
            const channelListeners = listeners[channel] ?? []
            for (const l of channelListeners) l(null, payload)
          }, delayMs)
          timers.push(timer)
        }
      }

      return (): void => {
        for (const timer of timers) clearTimeout(timer)
        ;(window as unknown as { electron?: unknown }).electron = originalElectron
      }
    }, [])

    return <Story />
  }
}

// ---------------------------------------------------------------------------
// Message factories
// ---------------------------------------------------------------------------

const now = Date.now()
const RUN_ID = 'run-story-1'

function makeTokenMsg(id: string, content: string, delayMs: number): ReplayMessage {
  const msg: AgentMessage = {
    id,
    runId: RUN_ID,
    stepName: 'implement-changes',
    role: 'assistant',
    type: 'token',
    content,
    timestamp: now + delayMs
  }
  return { channel: IPC_CHANNELS.RUN_MESSAGE, payload: msg, delayMs }
}

function makeShellMsg(
  id: string,
  content: string,
  type: 'shell-stdout' | 'shell-stderr',
  stepName: string,
  delayMs: number
): ReplayMessage {
  const msg: AgentMessage = {
    id,
    runId: RUN_ID,
    stepName,
    role: 'tool',
    type,
    content,
    timestamp: now + delayMs
  }
  return { channel: IPC_CHANNELS.RUN_MESSAGE, payload: msg, delayMs }
}

// ---------------------------------------------------------------------------
// Message sets for stories
// ---------------------------------------------------------------------------

const streamingMessages: ReplayMessage[] = [
  { channel: IPC_CHANNELS.RUN_STEP_STARTED, payload: { runId: RUN_ID, stepName: 'implement-changes' }, delayMs: 100 },
  makeTokenMsg('t1', 'Reading', 150),
  makeTokenMsg('t2', ' existing', 300),
  makeTokenMsg('t3', ' codebase', 450),
  makeTokenMsg('t4', '…\n', 600),
  makeTokenMsg('t5', 'Found relevant', 750),
  makeTokenMsg('t6', ' components.\n', 900),
  { channel: IPC_CHANNELS.RUN_STEP_STARTED, payload: { runId: RUN_ID, stepName: 'run-tests' }, delayMs: 1100 },
  makeShellMsg('s1', '  ✔ suite passes (12ms)', 'shell-stdout', 'run-tests', 1300),
  makeShellMsg('s2', '  ✔ all 24 tests passed', 'shell-stdout', 'run-tests', 1500)
]

function make20Messages(): ReplayMessage[] {
  const msgs: ReplayMessage[] = [
    { channel: IPC_CHANNELS.RUN_STEP_STARTED, payload: { runId: RUN_ID, stepName: 'analyse' }, delayMs: 50 }
  ]
  const lines = [
    'Scanning project structure…\n',
    'Found 42 TypeScript files.\n',
    'Identified 3 components to update.\n',
    'Reading ThemeToggle.tsx…\n',
    'Reading AppShell.tsx…\n',
    'Reading index.css…\n',
    'Planning changes…\n',
    'Writing ThemeToggle.tsx…\n',
    'Writing AppShell.tsx…\n',
    'Updating CSS variables…\n',
    'Done writing files.\n'
  ]
  lines.forEach((line, i) => {
    msgs.push(makeTokenMsg(`tok-${i}`, line, 100 + i * 80))
  })
  msgs.push({ channel: IPC_CHANNELS.RUN_STEP_COMPLETED, payload: { runId: RUN_ID, stepName: 'analyse', success: true }, delayMs: 1000 })
  msgs.push({ channel: IPC_CHANNELS.RUN_STEP_STARTED, payload: { runId: RUN_ID, stepName: 'run-tests' }, delayMs: 1100 })
  const testLines = [
    '  ✔ ThemeToggle renders (3ms)',
    '  ✔ dark mode toggle (5ms)',
    '  ✔ persists preference (8ms)',
    '  ✔ AppShell layout (2ms)',
    '  ✔ sidebar collapses (4ms)',
    '  ✔ keyboard shortcut (6ms)',
    '  ✔ command palette (9ms)',
    '  ✔ project registration (11ms)',
    '  Passed: 8, Failed: 0'
  ]
  testLines.forEach((line, i) => {
    msgs.push(makeShellMsg(`sh-${i}`, line, 'shell-stdout', 'run-tests', 1200 + i * 60))
  })
  msgs.push({ channel: IPC_CHANNELS.RUN_STEP_COMPLETED, payload: { runId: RUN_ID, stepName: 'run-tests', success: true }, delayMs: 1800 })
  msgs.push({ channel: IPC_CHANNELS.RUN_COMPLETED, payload: { runId: RUN_ID }, delayMs: 1900 })
  return msgs
}

const failedMessages: ReplayMessage[] = [
  { channel: IPC_CHANNELS.RUN_STEP_STARTED, payload: { runId: RUN_ID, stepName: 'run-migration' }, delayMs: 100 },
  makeShellMsg('e1', 'Connecting to database…', 'shell-stdout', 'run-migration', 300),
  makeShellMsg('e2', 'ERROR: relation "user_preferences" already exists', 'shell-stderr', 'run-migration', 500),
  { channel: IPC_CHANNELS.RUN_STEP_COMPLETED, payload: { runId: RUN_ID, stepName: 'run-migration', success: false }, delayMs: 700 },
  { channel: IPC_CHANNELS.RUN_FAILED, payload: { runId: RUN_ID, error: 'Migration failed: relation "user_preferences" already exists' }, delayMs: 800 }
]

// For ScrolledUp: many messages so the container overflows, then step-completed so the bar shows
const scrolledUpMessages: ReplayMessage[] = (() => {
  const msgs: ReplayMessage[] = [
    { channel: IPC_CHANNELS.RUN_STEP_STARTED, payload: { runId: RUN_ID, stepName: 'long-step' }, delayMs: 0 }
  ]
  for (let i = 0; i < 60; i++) {
    msgs.push(makeTokenMsg(`fill-${i}`, `Line ${i + 1}: processing item ${i + 1}…\n`, i * 5))
  }
  return msgs
})()

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

const meta: Meta<typeof RunOutput> = {
  title: 'Tasks/RunOutputPanel',
  component: RunOutput,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: 'var(--color-bg)' }}>
        <Story />
      </div>
    )
  ]
}

export default meta
type Story = StoryObj<typeof RunOutput>

// ---------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------

export const Empty: Story = {
  name: 'Empty',
  decorators: [withMockElectron()],
  args: { runId: null }
}

export const EmptyDark: Story = {
  name: 'Empty (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [withMockElectron()],
  args: { runId: null }
}

export const Streaming: Story = {
  name: 'Streaming (5 messages, mix of token/shell)',
  decorators: [withMockElectron({ replayMessages: streamingMessages })],
  args: { runId: RUN_ID }
}

export const StreamingDark: Story = {
  name: 'Streaming (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [withMockElectron({ replayMessages: streamingMessages })],
  args: { runId: RUN_ID }
}

export const Completed: Story = {
  name: 'Completed (20 messages)',
  decorators: [withMockElectron({ replayMessages: make20Messages() })],
  args: { runId: RUN_ID }
}

export const CompletedDark: Story = {
  name: 'Completed (20 messages, dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [withMockElectron({ replayMessages: make20Messages() })],
  args: { runId: RUN_ID }
}

export const Failed: Story = {
  name: 'Failed',
  decorators: [withMockElectron({ replayMessages: failedMessages })],
  args: { runId: RUN_ID }
}

export const FailedDark: Story = {
  name: 'Failed (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [withMockElectron({ replayMessages: failedMessages })],
  args: { runId: RUN_ID }
}

export const ScrolledUp: Story = {
  name: 'ScrolledUp (shows scroll-to-bottom button)',
  decorators: [withMockElectron({ replayMessages: scrolledUpMessages })],
  args: { runId: RUN_ID, initialScrolledUp: true }
}

export const ScrolledUpDark: Story = {
  name: 'ScrolledUp (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  decorators: [withMockElectron({ replayMessages: scrolledUpMessages })],
  args: { runId: RUN_ID, initialScrolledUp: true }
}

// ---------------------------------------------------------------------------
// Viewports
// ---------------------------------------------------------------------------

export const Viewport375: Story = {
  name: 'Viewport — 375px',
  parameters: { viewport: { defaultViewport: 'mobile' } },
  decorators: [withMockElectron({ replayMessages: streamingMessages })],
  args: { runId: RUN_ID }
}

export const Viewport768: Story = {
  name: 'Viewport — 768px',
  parameters: { viewport: { defaultViewport: 'tablet' } },
  decorators: [withMockElectron({ replayMessages: streamingMessages })],
  args: { runId: RUN_ID }
}

export const Viewport1280: Story = {
  name: 'Viewport — 1280px',
  parameters: { viewport: { defaultViewport: 'compact' } },
  decorators: [withMockElectron({ replayMessages: streamingMessages })],
  args: { runId: RUN_ID }
}

export const Viewport1440: Story = {
  name: 'Viewport — 1440px',
  parameters: { viewport: { defaultViewport: 'standard' } },
  decorators: [withMockElectron({ replayMessages: streamingMessages })],
  args: { runId: RUN_ID }
}

export const Viewport1920: Story = {
  name: 'Viewport — 1920px',
  parameters: { viewport: { defaultViewport: 'wide' } },
  decorators: [withMockElectron({ replayMessages: streamingMessages })],
  args: { runId: RUN_ID }
}
