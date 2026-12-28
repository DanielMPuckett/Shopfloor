import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Button } from '@components/ui/Button'
import { ResultBar } from '@components/tools/ResultBar'

/** What a tool's last check found, with the measured reason. Always directly under the tool's header. */
const meta: Meta<typeof ResultBar> = { title: 'Tools/ResultBar', component: ResultBar, parameters: { layout: 'fullscreen' } }
export default meta
type Story = StoryObj<typeof ResultBar>

export const Waiting: Story = { args: { state: 'waiting', reason: 'Queued behind 2 runs.' } }
export const Running: Story = { args: { state: 'running', reason: 'Checking 22 connections.' } }
export const Done: Story = { args: { state: 'done', reason: '22 connections checked, no wiring errors.' } }
export const NeedsYou: Story = {
  args: { state: 'needs-you', reason: 'This changes a live server.', children: <Button size="sm">Review the change</Button> }
}
export const Failed: Story = { args: { state: 'failed', reason: 'The page took 920 ms. The limit is 500 ms.' } }
