import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Card, CardHeader, CardBody, CardFooter } from '../renderer/src/components/ui/Card'
import { Button } from '../renderer/src/components/ui/Button'

const meta: Meta<typeof Card> = {
  title: 'UI/Card',
  component: Card,
  parameters: { layout: 'centered' },
  decorators: [(Story) => <div style={{ width: '360px' }}><Story /></div>]
}

export default meta
type Story = StoryObj<typeof Card>

export const Default: Story = {
  render: () => (
    <Card>
      <CardHeader title="Card title" subtitle="Optional subtitle" />
      <CardBody>
        <p style={{ fontSize: '14px' }}>Card body content goes here.</p>
      </CardBody>
    </Card>
  )
}

export const WithFooter: Story = {
  render: () => (
    <Card>
      <CardHeader title="Confirm action" subtitle="This cannot be undone" />
      <CardBody>
        <p style={{ fontSize: '14px' }}>Are you sure you want to continue?</p>
      </CardBody>
      <CardFooter>
        <Button variant="ghost" size="sm">Cancel</Button>
        <Button variant="destructive" size="sm">Delete</Button>
      </CardFooter>
    </Card>
  )
}

export const Elevated: Story = {
  render: () => (
    <Card variant="elevated">
      <CardHeader title="Elevated card" />
      <CardBody>
        <p style={{ fontSize: '14px' }}>This card has a shadow instead of a border.</p>
      </CardBody>
    </Card>
  )
}

export const Flat: Story = {
  render: () => (
    <Card variant="flat">
      <CardHeader title="Flat card" />
      <CardBody>
        <p style={{ fontSize: '14px' }}>No border, no shadow.</p>
      </CardBody>
    </Card>
  )
}

export const Interactive: Story = {
  render: () => (
    <Card interactive>
      <CardHeader title="Clickable card" subtitle="Hover to see shadow" />
      <CardBody>
        <p style={{ fontSize: '14px' }}>This card is interactive.</p>
      </CardBody>
    </Card>
  )
}

export const WithHeaderAction: Story = {
  render: () => (
    <Card>
      <CardHeader
        title="Project: my-app"
        subtitle="Last run 2 hours ago"
        action={<Button size="sm" variant="outline">Configure</Button>}
      />
      <CardBody>
        <p style={{ fontSize: '14px' }}>3 runs completed, 0 failed.</p>
      </CardBody>
    </Card>
  )
}
