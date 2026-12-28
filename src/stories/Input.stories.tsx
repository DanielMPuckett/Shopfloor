import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Search, Mail, Eye } from 'lucide-react'
import { Input } from '../renderer/src/components/ui/Input'
import { Textarea } from '../renderer/src/components/ui/Textarea'

const meta: Meta<typeof Input> = {
  title: 'UI/Input',
  component: Input,
  parameters: { layout: 'centered' },
  decorators: [(Story) => <div style={{ width: '320px' }}><Story /></div>]
}

export default meta
type Story = StoryObj<typeof Input>

export const Default: Story = {
  args: { placeholder: 'Enter text…' }
}

export const WithLabel: Story = {
  args: { label: 'Email address', placeholder: 'you@example.com', type: 'email' }
}

export const WithHint: Story = {
  args: { label: 'Username', placeholder: 'johndoe', hint: 'Only letters, numbers, and underscores' }
}

export const WithError: Story = {
  args: { label: 'Email', placeholder: 'you@example.com', error: 'Please enter a valid email address', value: 'notanemail' }
}

export const WithLeftIcon: Story = {
  args: { placeholder: 'Search…', leftIcon: <Search size={14} />, type: 'search' }
}

export const WithIcons: Story = {
  args: { label: 'Email', placeholder: 'you@example.com', leftIcon: <Mail size={14} />, rightIcon: <Eye size={14} /> }
}

export const Disabled: Story = {
  args: { label: 'Disabled field', value: 'Read-only value', disabled: true }
}

export const TextareaDefault: StoryObj<typeof Textarea> = {
  name: 'Textarea / Default',
  render: () => <Textarea placeholder="Write something…" label="Description" hint="Up to 500 characters" maxLength={500} />
}

export const TextareaError: StoryObj<typeof Textarea> = {
  name: 'Textarea / Error',
  render: () => <Textarea label="Notes" error="This field is required" />
}

export const TextareaAutoResize: StoryObj<typeof Textarea> = {
  name: 'Textarea / Auto-resize',
  render: () => <Textarea label="Message" autoResize placeholder="Type to auto-resize…" />
}
