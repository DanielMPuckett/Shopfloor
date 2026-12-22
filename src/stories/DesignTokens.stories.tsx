import React from 'react'
import type { Meta, StoryObj } from '@storybook/react'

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
          borderRadius: '6px',
          backgroundColor: `var(${token})`,
          border: '1px solid rgba(0,0,0,0.1)',
          flexShrink: 0
        }}
      />
      <div>
        <div style={{ fontSize: '13px', fontWeight: 500, color: 'var(--color-text)' }}>{label}</div>
        <div style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--color-text-muted)' }}>{token}</div>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div style={{ marginBottom: '32px' }}>
      <h2 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-text)', marginBottom: '16px', borderBottom: '1px solid var(--color-border)', paddingBottom: '8px' }}>
        {title}
      </h2>
      {children}
    </div>
  )
}

export const Colors: Story = {
  render: () => (
    <div style={{ maxWidth: '600px' }}>
      <Section title="Neutral">
        <Swatch token="--color-bg" label="Background" />
        <Swatch token="--color-bg-subtle" label="Background subtle" />
        <Swatch token="--color-bg-raised" label="Background raised" />
        <Swatch token="--color-border" label="Border" />
        <Swatch token="--color-text" label="Text" />
        <Swatch token="--color-text-muted" label="Text muted" />
        <Swatch token="--color-text-faint" label="Text faint" />
      </Section>
      <Section title="Brand">
        <Swatch token="--color-accent" label="Accent" />
        <Swatch token="--color-accent-hover" label="Accent hover" />
        <Swatch token="--color-accent-subtle" label="Accent subtle" />
      </Section>
      <Section title="Status">
        <Swatch token="--color-success" label="Success" />
        <Swatch token="--color-warning" label="Warning" />
        <Swatch token="--color-error" label="Error" />
        <Swatch token="--color-info" label="Info" />
      </Section>
    </div>
  )
}

export const Typography: Story = {
  render: () => (
    <div style={{ maxWidth: '600px' }}>
      <Section title="Sans-serif (Inter)">
        {([12, 13, 14, 16, 18, 20, 24, 32] as const).map((size) => (
          <div key={size} style={{ fontSize: `${size}px`, color: 'var(--color-text)', marginBottom: '8px', fontFamily: 'var(--font-sans)' }}>
            {size}px — The quick brown fox jumps over the lazy dog
          </div>
        ))}
      </Section>
      <Section title="Monospace (Geist Mono)">
        {([12, 13, 14, 16] as const).map((size) => (
          <div key={size} style={{ fontSize: `${size}px`, color: 'var(--color-text)', marginBottom: '8px', fontFamily: 'var(--font-mono)' }}>
            {size}px — console.log({'{"hello": "world"}'})
          </div>
        ))}
      </Section>
    </div>
  )
}

export const Spacing: Story = {
  render: () => (
    <div style={{ maxWidth: '600px' }}>
      <Section title="Spacing scale">
        {[
          { token: '--spacing-1', size: '4px' },
          { token: '--spacing-2', size: '8px' },
          { token: '--spacing-3', size: '12px' },
          { token: '--spacing-4', size: '16px' },
          { token: '--spacing-6', size: '24px' },
          { token: '--spacing-8', size: '32px' },
          { token: '--spacing-12', size: '48px' },
          { token: '--spacing-16', size: '64px' }
        ].map(({ token, size }) => (
          <div key={token} style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '8px' }}>
            <div style={{ width: size, height: '20px', backgroundColor: 'var(--color-accent)', borderRadius: '2px', flexShrink: 0 }} />
            <span style={{ fontSize: '12px', fontFamily: 'var(--font-mono)', color: 'var(--color-text-muted)' }}>{token} = {size}</span>
          </div>
        ))}
      </Section>
    </div>
  )
}

export const Radius: Story = {
  render: () => (
    <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
      {[
        { token: '--radius-sm', label: 'radius-sm (4px)' },
        { token: '--radius-md', label: 'radius-md (6px)' },
        { token: '--radius-lg', label: 'radius-lg (10px)' }
      ].map(({ token, label }) => (
        <div key={token} style={{ textAlign: 'center' }}>
          <div style={{ width: '80px', height: '80px', borderRadius: `var(${token})`, border: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg-subtle)' }} />
          <div style={{ fontSize: '11px', marginTop: '8px', fontFamily: 'var(--font-mono)', color: 'var(--color-text-muted)' }}>{label}</div>
        </div>
      ))}
    </div>
  )
}

export const Shadows: Story = {
  render: () => (
    <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap', padding: '24px' }}>
      {[
        { token: '--shadow-sm', label: 'shadow-sm' },
        { token: '--shadow-md', label: 'shadow-md' },
        { token: '--shadow-lg', label: 'shadow-lg' }
      ].map(({ token, label }) => (
        <div key={token} style={{ textAlign: 'center' }}>
          <div style={{ width: '100px', height: '60px', borderRadius: '6px', boxShadow: `var(${token})`, backgroundColor: 'var(--color-bg)' }} />
          <div style={{ fontSize: '11px', marginTop: '8px', fontFamily: 'var(--font-mono)', color: 'var(--color-text-muted)' }}>{label}</div>
        </div>
      ))}
    </div>
  )
}

export const AllTokens: Story = {
  name: 'All Tokens',
  render: () => (
    <div style={{ columns: '2', gap: '32px', maxWidth: '900px' }}>
      <div style={{ breakInside: 'avoid', marginBottom: '24px' }}>
        <h3 style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text)', marginBottom: '12px' }}>Colors</h3>
        {['--color-bg', '--color-bg-subtle', '--color-bg-raised', '--color-border', '--color-text', '--color-text-muted', '--color-text-faint', '--color-accent', '--color-accent-hover', '--color-accent-subtle', '--color-success', '--color-warning', '--color-error', '--color-info'].map(t => (
          <div key={t} style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            <div style={{ width: '20px', height: '20px', backgroundColor: `var(${t})`, border: '1px solid rgba(0,0,0,0.1)', borderRadius: '3px', flexShrink: 0 }} />
            <span style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--color-text-muted)' }}>{t}</span>
          </div>
        ))}
      </div>
      <div style={{ breakInside: 'avoid' }}>
        <h3 style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text)', marginBottom: '12px' }}>Spacing / Radius / Shadow</h3>
        {['--spacing-1', '--spacing-2', '--spacing-4', '--spacing-8', '--radius-sm', '--radius-md', '--radius-lg', '--shadow-sm', '--shadow-md', '--shadow-lg', '--transition-fast', '--transition-base', '--transition-slow'].map(t => (
          <div key={t} style={{ marginBottom: '4px' }}>
            <span style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--color-text-muted)' }}>{t}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
