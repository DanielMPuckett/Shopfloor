import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Dialog, DialogTrigger, DialogContent, DialogClose } from '../renderer/src/components/ui/Dialog'
import { Button } from '../renderer/src/components/ui/Button'

const meta: Meta = {
  title: 'UI/Dialog',
  parameters: { layout: 'centered' }
}

export default meta
type Story = StoryObj

export const Small: Story = {
  render: () => (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">Open small dialog</Button>
      </DialogTrigger>
      <DialogContent size="sm" title="Confirm deletion" description="This action cannot be undone."
        footer={
          <>
            <DialogClose asChild><Button variant="ghost" size="sm">Cancel</Button></DialogClose>
            <Button variant="destructive" size="sm">Delete</Button>
          </>
        }
      >
        <p style={{ fontSize: '14px' }}>Are you sure you want to delete this item?</p>
      </DialogContent>
    </Dialog>
  )
}

export const Medium: Story = {
  render: () => (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">Open medium dialog</Button>
      </DialogTrigger>
      <DialogContent size="md" title="Edit project settings" description="Changes are saved immediately."
        footer={
          <>
            <DialogClose asChild><Button variant="ghost" size="sm">Cancel</Button></DialogClose>
            <Button variant="primary" size="sm">Save changes</Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <p style={{ fontSize: '14px' }}>Medium dialog body content.</p>
          <p style={{ fontSize: '14px' }}>Multiple elements can live here.</p>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export const Large: Story = {
  render: () => (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">Open large dialog</Button>
      </DialogTrigger>
      <DialogContent size="lg" title="Pipeline configuration">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {Array.from({ length: 8 }, (_, i) => (
            <p key={i} style={{ fontSize: '14px' }}>Content row {i + 1}</p>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export const WithLongContent: Story = {
  name: 'Long scrollable content',
  render: () => (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">Open scrollable dialog</Button>
      </DialogTrigger>
      <DialogContent size="md" title="Terms of service"
        footer={<Button variant="primary" size="sm">Accept</Button>}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {Array.from({ length: 20 }, (_, i) => (
            <p key={i} style={{ fontSize: '14px' }}>Paragraph {i + 1} of the terms of service. Lorem ipsum dolor sit amet consectetur adipiscing elit.</p>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
