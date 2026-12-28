import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { StateLabel, WORK_STATE, type WorkState } from '@components/ui/StateLabel'

/** A status lamp with its name. The five states are the only things colour stands for. */
const meta: Meta<typeof StateLabel> = { title: 'UI/StateLabel', component: StateLabel, parameters: { layout: 'centered' } }
export default meta
type Story = StoryObj<typeof StateLabel>

export const Running: Story = { args: { state: 'running' } }
export const OwnWords: Story = { args: { state: 'waiting', children: 'Queued behind 2 runs' } }
export const EveryState: Story = {
  render: () => (
    <div className="flex flex-col gap-2">
      {(Object.keys(WORK_STATE) as WorkState[]).map((state) => <StateLabel key={state} state={state} />)}
    </div>
  )
}
