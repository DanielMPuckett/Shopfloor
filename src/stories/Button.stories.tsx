import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Download, Plus, Trash2 } from 'lucide-react'
import { Button } from '../renderer/src/components/ui/Button'

const meta: Meta<typeof Button> = {
  title: 'UI/Button',
  component: Button,
  parameters: {
    layout: 'centered'
  },
  argTypes: {
    variant: {
      control: 'select',
      options: ['primary', 'default', 'secondary', 'outline', 'ghost', 'destructive', 'link']
    },
    size: { control: 'select', options: ['sm', 'md', 'default', 'lg', 'icon'] }
  }
}

export default meta
type Story = StoryObj<typeof Button>

export const Primary: Story = {
  args: { variant: 'primary', children: 'Primary Button' }
}

export const Secondary: Story = {
  args: { variant: 'secondary', children: 'Secondary Button' }
}

export const Outline: Story = {
  args: { variant: 'outline', children: 'Outline Button' }
}

export const Ghost: Story = {
  args: { variant: 'ghost', children: 'Ghost Button' }
}

export const Destructive: Story = {
  args: { variant: 'destructive', children: 'Delete' }
}

export const Loading: Story = {
  args: { variant: 'primary', loading: true, children: 'Saving…' }
}

export const WithLeftIcon: Story = {
  args: { variant: 'primary', leftIcon: <Plus size={16} />, children: 'Add Item' }
}

export const WithRightIcon: Story = {
  args: { variant: 'outline', rightIcon: <Download size={16} />, children: 'Export' }
}

export const Disabled: Story = {
  args: { variant: 'primary', disabled: true, children: 'Disabled' }
}

export const Sizes: Story = {
  render: () => (
    <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
      <Button size="sm">Small</Button>
      <Button size="md">Medium</Button>
      <Button size="lg">Large</Button>
    </div>
  )
}

export const AllVariants: Story = {
  render: () => (
    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
      <Button variant="primary">Primary</Button>
      <Button variant="secondary">Secondary</Button>
      <Button variant="outline">Outline</Button>
      <Button variant="ghost">Ghost</Button>
      <Button variant="destructive" leftIcon={<Trash2 size={14} />}>Delete</Button>
      <Button variant="link">Link</Button>
    </div>
  )
}
