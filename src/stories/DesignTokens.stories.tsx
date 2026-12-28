import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'

const meta: Meta = {
  title: 'Design System/Tokens',
  parameters: { layout: 'padded' }
}
export default meta
type Story = StoryObj

function Swatch({ token, label }: { token: string; label: string }): React.JSX.Element {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
      <div
        style={{
          width: '48px',
          height: '48px',
          borderRadius: 'var(--radius-md)',
          backgroundColor: `var(${token})`,
          border: '1px solid var(--color-border)',
          flexShrink: 0
        }}
      />
      <div>
        <div style={{ fontSize: 'var(--text-xs)', fontWeight: 500, color: 'var(--color-text)' }}>{label}</div>
        <div style={{ fontSize: 'var(--text-2xs)', fontFamily: 'var(--font-mono)', color: 'var(--color-text-muted)' }}>{token}</div>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div style={{ marginBottom: '32px' }}>
      <h2 style={{ fontSize: 'var(--text-base)', fontWeight: 600, color: 'var(--color-text)', marginBottom: '16px', borderBottom: '1px solid var(--color-border)', paddingBottom: '8px' }}>
        {title}
      </h2>
      {children}
    </div>
  )
}

export const Colors: Story = {
  render: () => (
    <div style={{ maxWidth: '600px' }}>
      <Section title="Surfaces">
        <Swatch token="--color-bg" label="Ground: the page" />
        <Swatch token="--color-bg-subtle" label="Side: bars and side panels" />
        <Swatch token="--color-bg-raised" label="Raised: inputs and menus" />
        <Swatch token="--color-floor" label="Floor: canvases and code" />
        <Swatch token="--color-node" label="Node: things on a canvas, item chips" />
        <Swatch token="--color-border" label="Line" />
      </Section>
      <Section title="Text and actions">
        <Swatch token="--color-text" label="Ink" />
        <Swatch token="--color-text-muted" label="Muted" />
        <Swatch token="--color-text-faint" label="Faint" />
        <Swatch token="--color-accent" label="Main action" />
        <Swatch token="--color-on-accent" label="Text on the main action" />
      </Section>
      <Section title="State, for lamps and shapes">
        <Swatch token="--color-waiting" label="Waiting" />
        <Swatch token="--color-running" label="Running" />
        <Swatch token="--color-done" label="Done" />
        <Swatch token="--color-needs-you" label="Needs you" />
        <Swatch token="--color-failed" label="Failed" />
      </Section>
      <Section title="State, for text">
        <Swatch token="--color-info" label="Running" />
        <Swatch token="--color-success" label="Done" />
        <Swatch token="--color-warning" label="Needs you" />
        <Swatch token="--color-error" label="Failed" />
      </Section>
    </div>
  )
}

export const Typography: Story = {
  render: () => (
    <div style={{ maxWidth: '700px' }}>
      <Section title="Interface, Barlow Semi Condensed">
        {['2xs', 'xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl'].map((size) => (
          <div key={size} style={{ fontSize: `var(--text-${size})`, marginBottom: '8px' }}>
            text-{size}: The node signs in, then starts over
          </div>
        ))}
      </Section>
      <Section title="Code, Geist Mono">
        <div style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)' }}>const run = await start(pipeline)</div>
      </Section>
      <Section title="Brand name only, Big Shoulders Stencil Display">
        <div style={{ fontFamily: 'var(--font-brand)', fontSize: 'var(--text-3xl)', color: 'var(--color-needs-you)' }}>Shopfloor</div>
      </Section>
    </div>
  )
}

export const Radius: Story = {
  render: () => (
    <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
      {['--radius-sm', '--radius-md', '--radius-lg', '--radius-xl'].map((token) => (
        <div key={token} style={{ textAlign: 'center' }}>
          <div style={{ width: '80px', height: '80px', borderRadius: `var(${token})`, backgroundColor: 'var(--color-node)' }} />
          <div style={{ fontSize: 'var(--text-2xs)', marginTop: '8px', fontFamily: 'var(--font-mono)' }}>{token}</div>
        </div>
      ))}
    </div>
  )
}
