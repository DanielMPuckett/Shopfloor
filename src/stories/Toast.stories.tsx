import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { toast, ToastProvider } from '../renderer/src/components/ui/Toast'
import { Button } from '../renderer/src/components/ui/Button'

const meta: Meta = {
  title: 'UI/Toast',
  parameters: { layout: 'centered' },
  decorators: [
    (Story: React.ComponentType) => (
      <>
        <ToastProvider />
        <Story />
      </>
    )
  ]
}

export default meta
type Story = StoryObj

export const Success: Story = {
  render: () => (
    <Button variant="primary" onClick={() => toast.success('Task completed successfully', { description: 'Branch pushed to origin.' })}>
      Show success toast
    </Button>
  )
}

export const Error: Story = {
  render: () => (
    <Button variant="destructive" onClick={() => toast.error('Pipeline failed', { description: 'The generate step exited with code 1.' })}>
      Show error toast
    </Button>
  )
}

export const Warning: Story = {
  render: () => (
    <Button variant="outline" onClick={() => toast.warning('Worktree pool full', { description: 'Task queued — will start when a slot opens.' })}>
      Show warning toast
    </Button>
  )
}

export const WithAction: Story = {
  render: () => (
    <Button variant="outline" onClick={() =>
      toast.success('Skill file updated', {
        description: 'The improvement agent rewrote backend-engineer.md.',
        action: { label: 'Review', onClick: () => {} }
      })
    }>
      Show toast with action
    </Button>
  )
}

export const AllTypes: Story = {
  render: () => (
    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
      <Button size="sm" onClick={() => toast.success('Success!')}>Success</Button>
      <Button size="sm" variant="destructive" onClick={() => toast.error('Error!')}>Error</Button>
      <Button size="sm" variant="outline" onClick={() => toast.warning('Warning!')}>Warning</Button>
      <Button size="sm" variant="secondary" onClick={() => toast.info('Info!')}>Info</Button>
    </div>
  )
}
