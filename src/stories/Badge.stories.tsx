import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Badge } from '../renderer/src/components/ui/Badge'

const meta: Meta<typeof Badge> = {
  title: 'UI/Badge',
  component: Badge,
  parameters: { layout: 'centered' }
}

export default meta
type Story = StoryObj<typeof Badge>

export const Default: Story = { args: { children: 'Default', variant: 'default' } }
export const Success: Story = { args: { children: 'Success', variant: 'success' } }
export const Warning: Story = { args: { children: 'Warning', variant: 'warning' } }
export const Error: Story = { args: { children: 'Error', variant: 'error' } }
export const Info: Story = { args: { children: 'Info', variant: 'info' } }
export const Outline: Story = { args: { children: 'Outline', variant: 'outline' } }

export const WithDot: Story = {
  args: { children: 'Active', variant: 'success', dot: true }
}

export const Removable: Story = {
  args: { children: 'React', variant: 'default', onRemove: () => {} }
}

export const AllVariants: Story = {
  render: () => (
    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
      <Badge variant="default">Default</Badge>
      <Badge variant="success" dot>Success</Badge>
      <Badge variant="warning" dot>Warning</Badge>
      <Badge variant="error" dot>Error</Badge>
      <Badge variant="info" dot>Info</Badge>
      <Badge variant="outline" onRemove={() => {}}>Removable</Badge>
    </div>
  )
}

export const SmallSize: Story = {
  render: () => (
    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
      <Badge size="sm" variant="success" dot>Running</Badge>
      <Badge size="sm" variant="error">Failed</Badge>
      <Badge size="sm" variant="default" onRemove={() => {}}>Tag</Badge>
    </div>
  )
}
