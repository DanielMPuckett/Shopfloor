import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Settings, Trash2, Download, Edit } from 'lucide-react'
import { Select } from '../renderer/src/components/ui/Select'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuLabel } from '../renderer/src/components/ui/DropdownMenu'
import { Button } from '../renderer/src/components/ui/Button'

const meta: Meta = {
  title: 'UI/Select & Dropdown',
  parameters: { layout: 'centered' },
  decorators: [(Story: React.ComponentType) => <div style={{ minWidth: '280px' }}><Story /></div>]
}

export default meta
type Story = StoryObj

export const SelectDefault: Story = {
  name: 'Select / Default',
  render: () => (
    <Select
      label="Provider"
      placeholder="Choose provider…"
      options={[
        { value: 'ollama', label: 'Ollama (local)' },
        { value: 'anthropic', label: 'Anthropic Claude' },
        { value: 'codex', label: 'Codex CLI' },
        { value: 'cursor', label: 'Cursor CLI' }
      ]}
    />
  )
}

export const SelectGrouped: Story = {
  name: 'Select / Grouped options',
  render: () => (
    <Select
      label="Model"
      placeholder="Choose model…"
      groups={[
        { label: 'Ollama', options: [{ value: 'llama3.2', label: 'llama3.2' }, { value: 'codellama', label: 'codellama' }] },
        { label: 'Anthropic', options: [{ value: 'claude-sonnet', label: 'Claude Sonnet' }, { value: 'claude-haiku', label: 'Claude Haiku' }] }
      ]}
    />
  )
}

export const SelectLoading: Story = {
  name: 'Select / Loading',
  render: () => (
    <Select label="Model" placeholder="Loading models…" loading options={[]} />
  )
}

export const SelectError: Story = {
  name: 'Select / Error',
  render: () => (
    <Select label="Provider" error="Please select a provider" options={[{ value: 'ollama', label: 'Ollama' }]} />
  )
}

export const DropdownBasic: Story = {
  name: 'DropdownMenu / Basic',
  render: () => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">Actions</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>View details</DropdownMenuItem>
        <DropdownMenuItem>Edit</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive>Delete</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export const DropdownWithIcons: Story = {
  name: 'DropdownMenu / With icons & shortcuts',
  render: () => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" leftIcon={<Settings size={14} />}>Settings</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>Project</DropdownMenuLabel>
        <DropdownMenuItem icon={<Edit size={14} />} shortcut="⌘E">Edit pipeline</DropdownMenuItem>
        <DropdownMenuItem icon={<Download size={14} />} shortcut="⌘D">Export config</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon={<Trash2 size={14} />} destructive shortcut="⌘⌫">Remove project</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
