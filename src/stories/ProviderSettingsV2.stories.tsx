/**
 * THROWAWAY DESIGN — not for production
 *
 * What this shows: Three radically different layouts for provider settings.
 *   Switch variants with the floating bar at the bottom of Storybook.
 *
 *   A — Dense Table  (Linear-style): full-width table, right-side drawer
 *   B — Card Grid    (Vercel-style): grouped cards, centered modal
 *   C — Master-Detail (Raycast-style): split panel, inline form, no overlay
 *
 * Key design shift from V1:
 *   - No per-provider brand colors. Uniform icon containers.
 *   - New neutral dark palette (not CSS token dependent) so the redesign
 *     direction is visible without touching the real theme.
 *   - Status communicated by semantic color (green/amber/red) only.
 *   - Accent: indigo-600 (#6366F1) — single cohesive color.
 *
 * Open questions for the engineer after user picks a winner:
 *   - Which configure flow (drawer / modal / inline) best matches Electron UX?
 *   - Is the flat neutral theme right, or do we want a warm dark like VSCode?
 *   - Should there be a "Local" vs "Cloud" section header on the providers list?
 */

import type { Meta, StoryObj } from '@storybook/react'
import React from 'react'
import {
  Server, Bot, Terminal, Cpu, Sparkles, MessageSquare,
  CheckCircle2, Eye, EyeOff, X, ChevronRight,
  Globe, Lock, ArrowRight, ShieldCheck, Zap, Settings
} from 'lucide-react'

// ---------------------------------------------------------------------------
// Design tokens — new palette (bypasses CSS vars to show the new direction)
// ---------------------------------------------------------------------------

const T = {
  bg:              '#0C0C0E',
  surface:         '#131316',
  surfaceRaised:   '#1C1C21',
  surfaceHover:    '#1F1F25',
  border:          '#27272A',
  borderSubtle:    '#1E1E22',
  text:            '#F4F4F5',
  textMuted:       '#A1A1AA',
  textFaint:       '#52525B',
  accent:          '#6366F1',
  accentHover:     '#4F52D9',
  accentSubtle:    'rgba(99,102,241,0.12)',
  accentBorder:    'rgba(99,102,241,0.3)',
  success:         '#22C55E',
  successSubtle:   'rgba(34,197,94,0.1)',
  successBorder:   'rgba(34,197,94,0.25)',
  warning:         '#F59E0B',
  warningSubtle:   'rgba(245,158,11,0.1)',
  warningBorder:   'rgba(245,158,11,0.25)',
  error:           '#EF4444',
  errorSubtle:     'rgba(239,68,68,0.1)',
  errorBorder:     'rgba(239,68,68,0.25)',
  radius:          '6px',
  radiusLg:        '10px',
  font:            '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif',
  fontMono:        '"JetBrains Mono", "Fira Code", "Cascadia Code", monospace',
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type AuthType = 'url' | 'apikey' | 'oauth'
type ProviderStatus = 'connected' | 'unconfigured' | 'offline'
type TestState = 'idle' | 'testing' | 'success' | 'error'

interface ProviderDef {
  id: string
  label: string
  description: string
  type: 'local' | 'api' | 'subscription'
  icon: React.ReactNode
  status: ProviderStatus
  statusText: string
  authType: AuthType
  connectedAs?: string
  models?: string[]
}

// ---------------------------------------------------------------------------
// Provider data
// ---------------------------------------------------------------------------

const PROVIDERS: ProviderDef[] = [
  {
    id: 'ollama', label: 'Ollama', description: 'Run models locally on your machine — no API key needed.',
    type: 'local', icon: <Server size={16} />,
    status: 'connected', statusText: '3 models available', authType: 'url',
    models: ['llama3.2:3b', 'mistral:7b', 'codellama:13b']
  },
  {
    id: 'anthropic', label: 'Anthropic API', description: 'Access Claude models via API key from Anthropic Console.',
    type: 'api', icon: <Bot size={16} />,
    status: 'unconfigured', statusText: 'No API key', authType: 'apikey'
  },
  {
    id: 'claude-code', label: 'Claude Code', description: 'Use your Anthropic subscription via the Claude Code CLI.',
    type: 'subscription', icon: <Terminal size={16} />,
    status: 'connected', statusText: 'dan@example.com', authType: 'oauth',
    connectedAs: 'dan@example.com'
  },
  {
    id: 'openai', label: 'OpenAI API', description: 'Access GPT-4o and o-series models via OpenAI Platform key.',
    type: 'api', icon: <Sparkles size={16} />,
    status: 'unconfigured', statusText: 'No API key', authType: 'apikey'
  },
  {
    id: 'chatgpt', label: 'ChatGPT', description: 'Use your ChatGPT Plus or Team subscription via browser OAuth.',
    type: 'subscription', icon: <MessageSquare size={16} />,
    status: 'offline', statusText: 'Session expired', authType: 'oauth'
  },
  {
    id: 'cursor', label: 'Cursor', description: "Run Cursor's background agent using your Cursor subscription.",
    type: 'subscription', icon: <Cpu size={16} />,
    status: 'unconfigured', statusText: 'Not connected', authType: 'oauth'
  }
]

const PROVIDERS_ALL_ON: ProviderDef[] = PROVIDERS.map(p => ({
  ...p,
  status: 'connected' as ProviderStatus,
  statusText: p.authType === 'url' ? '3 models available' : p.authType === 'apikey' ? 'Key saved · 2 models' : 'dan@example.com',
  connectedAs: 'dan@example.com',
  models: p.authType === 'url' ? ['llama3.2:3b', 'mistral:7b', 'codellama:13b'] : ['gpt-4o', 'gpt-4o-mini']
}))

// ---------------------------------------------------------------------------
// Shared primitives
// ---------------------------------------------------------------------------

function StatusDot({ status }: { status: ProviderStatus }): React.JSX.Element {
  const color = status === 'connected' ? T.success : status === 'unconfigured' ? T.textFaint : T.error
  return (
    <span
      style={{
        display: 'inline-block', width: 7, height: 7,
        borderRadius: '50%', backgroundColor: color, flexShrink: 0
      }}
    />
  )
}

function StatusBadge({ status, text }: { status: ProviderStatus; text: string }): React.JSX.Element {
  const cfg = {
    connected:    { bg: T.successSubtle,  border: T.successBorder,  color: T.success },
    unconfigured: { bg: 'transparent',    border: T.border,          color: T.textFaint },
    offline:      { bg: T.errorSubtle,    border: T.errorBorder,    color: T.error }
  }[status]
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '2px 8px', borderRadius: 20, fontSize: 11, fontWeight: 500,
      backgroundColor: cfg.bg, border: `1px solid ${cfg.border}`, color: cfg.color,
      whiteSpace: 'nowrap', flexShrink: 0
    }}>
      <span style={{ width: 5, height: 5, borderRadius: '50%', backgroundColor: cfg.color, display: 'inline-block' }} />
      {text}
    </span>
  )
}

function TypeBadge({ type }: { type: ProviderDef['type'] }): React.JSX.Element {
  const cfg = {
    local:        { label: 'Local',        bg: T.accentSubtle,  color: T.accent },
    api:          { label: 'API Key',      bg: T.surfaceRaised, color: T.textMuted },
    subscription: { label: 'Subscription', bg: T.surfaceRaised, color: T.textMuted }
  }[type]
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center',
      padding: '2px 7px', borderRadius: 4, fontSize: 10, fontWeight: 600,
      backgroundColor: cfg.bg, color: cfg.color,
      letterSpacing: '0.03em', textTransform: 'uppercase' as const
    }}>
      {cfg.label}
    </span>
  )
}

function ProviderIcon({ icon, status }: { icon: React.ReactNode; status: ProviderStatus }): React.JSX.Element {
  const color = status === 'connected' ? T.accent : T.textFaint
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: 34, height: 34, borderRadius: T.radius, flexShrink: 0,
      backgroundColor: T.surfaceRaised, border: `1px solid ${T.border}`, color
    }}>
      {icon}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Shared configure forms (used differently by each variant)
// ---------------------------------------------------------------------------

function UrlConfigForm({ onSave, onCancel }: { onSave: () => void; onCancel: () => void }): React.JSX.Element {
  const [url, setUrl] = React.useState('http://localhost:11434')
  const [test, setTest] = React.useState<TestState>('idle')

  async function handleTest(): Promise<void> {
    setTest('testing')
    await new Promise(r => setTimeout(r, 900))
    setTest('success')
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: T.textMuted, marginBottom: 6 }}>
          Base URL
        </label>
        <input
          value={url}
          onChange={e => setUrl(e.target.value)}
          style={{
            width: '100%', boxSizing: 'border-box', padding: '8px 12px',
            backgroundColor: T.surfaceRaised, border: `1px solid ${T.border}`,
            borderRadius: T.radius, color: T.text, fontSize: 13,
            fontFamily: T.fontMono, outline: 'none'
          }}
        />
        <p style={{ fontSize: 11, color: T.textFaint, marginTop: 5 }}>Default: http://localhost:11434</p>
      </div>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '10px 12px', borderRadius: T.radius,
        backgroundColor: T.surfaceRaised, border: `1px solid ${T.border}`
      }}>
        <Server size={12} style={{ color: T.textFaint, flexShrink: 0 }} />
        <span style={{ fontSize: 11, color: T.textFaint }}>
          Run <code style={{ fontFamily: T.fontMono, fontSize: 11 }}>ollama serve</code> before testing. Available models will appear in the pipeline editor.
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 4 }}>
        <button onClick={() => { void handleTest() }} style={GHOST_BTN}>
          {test === 'idle' && 'Test connection'}
          {test === 'testing' && 'Testing…'}
          {test === 'success' && <span style={{ color: T.success }}>✓ Connected</span>}
          {test === 'error' && <span style={{ color: T.error }}>✗ Failed</span>}
        </button>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={onCancel} style={OUTLINE_BTN}>Cancel</button>
          <button onClick={onSave} style={PRIMARY_BTN}>Save</button>
        </div>
      </div>
    </div>
  )
}

function ApiKeyForm({ keyPrefix, onSave, onCancel, variant = 'unconfigured' }: {
  keyPrefix: string; onSave: () => void; onCancel: () => void; variant?: 'unconfigured' | 'configured'
}): React.JSX.Element {
  const [show, setShow] = React.useState(false)
  const [test, setTest] = React.useState<TestState>('idle')

  async function handleTest(): Promise<void> {
    setTest('testing')
    await new Promise(r => setTimeout(r, 1200))
    setTest(variant === 'configured' ? 'success' : 'error')
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <label style={{ display: 'block', fontSize: 12, fontWeight: 500, color: T.textMuted, marginBottom: 6 }}>
          API Key
        </label>
        <div style={{ position: 'relative' }}>
          <input
            type={show ? 'text' : 'password'}
            placeholder={`${keyPrefix}…`}
            defaultValue={variant === 'configured' ? `${keyPrefix}••••••••••••••XzaB` : ''}
            style={{
              width: '100%', boxSizing: 'border-box', padding: '8px 36px 8px 12px',
              backgroundColor: T.surfaceRaised, border: `1px solid ${T.border}`,
              borderRadius: T.radius, color: T.text, fontSize: 13,
              fontFamily: T.fontMono, outline: 'none'
            }}
          />
          <button
            onClick={() => setShow(s => !s)}
            style={{
              position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)',
              background: 'none', border: 'none', cursor: 'pointer', color: T.textFaint, padding: 2
            }}
          >
            {show ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
        </div>
      </div>
      <div style={{
        display: 'flex', alignItems: 'flex-start', gap: 8,
        padding: '10px 12px', borderRadius: T.radius,
        backgroundColor: T.accentSubtle, border: `1px solid ${T.accentBorder}`
      }}>
        <ShieldCheck size={12} style={{ color: T.accent, flexShrink: 0, marginTop: 1 }} />
        <span style={{ fontSize: 11, color: T.textMuted }}>
          Encrypted by your OS keychain (same as VS Code). Never written to disk or sent off-device.
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 4 }}>
        <button onClick={() => { void handleTest() }} style={GHOST_BTN}>
          {test === 'idle' && 'Test key'}
          {test === 'testing' && 'Testing…'}
          {test === 'success' && <span style={{ color: T.success }}>✓ Key is valid</span>}
          {test === 'error' && <span style={{ color: T.error }}>✗ Key invalid</span>}
        </button>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={onCancel} style={OUTLINE_BTN}>Cancel</button>
          <button onClick={onSave} style={PRIMARY_BTN}>Save key</button>
        </div>
      </div>
    </div>
  )
}

function OAuthForm({ variant = 'disconnected', onDisconnect, onCancel }: {
  variant?: 'disconnected' | 'connected'; onDisconnect?: () => void; onCancel: () => void
}): React.JSX.Element {
  const [connecting, setConnecting] = React.useState(false)
  const [connected, setConnected] = React.useState(variant === 'connected')

  async function handleConnect(): Promise<void> {
    setConnecting(true)
    await new Promise(r => setTimeout(r, 2000))
    setConnecting(false)
    setConnected(true)
  }

  if (connected) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 12,
          padding: '12px 14px', borderRadius: T.radius,
          backgroundColor: T.successSubtle, border: `1px solid ${T.successBorder}`
        }}>
          <CheckCircle2 size={18} style={{ color: T.success, flexShrink: 0 }} />
          <div>
            <p style={{ fontSize: 13, fontWeight: 500, color: T.text, margin: 0 }}>Account connected</p>
            <p style={{ fontSize: 11, color: T.textMuted, margin: '2px 0 0' }}>dan@example.com</p>
          </div>
        </div>
        <div style={{
          display: 'flex', alignItems: 'flex-start', gap: 8,
          padding: '10px 12px', borderRadius: T.radius,
          backgroundColor: T.accentSubtle, border: `1px solid ${T.accentBorder}`
        }}>
          <ShieldCheck size={12} style={{ color: T.accent, flexShrink: 0, marginTop: 1 }} />
          <span style={{ fontSize: 11, color: T.textMuted }}>
            Session token is encrypted in the OS keychain. To switch accounts, disconnect first.
          </span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 4 }}>
          <button
            onClick={() => { setConnected(false); onDisconnect?.() }}
            style={{ ...OUTLINE_BTN, borderColor: T.error, color: T.error }}
          >
            Disconnect
          </button>
          <button onClick={onCancel} style={OUTLINE_BTN}>Close</button>
        </div>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16,
        padding: '20px', borderRadius: T.radius,
        backgroundColor: T.surfaceRaised, border: `1px solid ${T.border}`
      }}>
        {[
          { icon: <Zap size={15} />, label: 'Shopfloor' },
          { icon: <ArrowRight size={12} style={{ color: T.textFaint }} />, label: null },
          { icon: <Globe size={15} />, label: 'Your browser' },
          { icon: <ArrowRight size={12} style={{ color: T.textFaint }} />, label: null },
          { icon: <Lock size={15} />, label: 'OS keychain' }
        ].map((item, i) =>
          item.label !== null
            ? (
              <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
                <span style={{
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  width: 32, height: 32, borderRadius: T.radius,
                  backgroundColor: T.surface, border: `1px solid ${T.border}`, color: T.textMuted
                }}>{item.icon}</span>
                <span style={{ fontSize: 10, color: T.textFaint }}>{item.label}</span>
              </div>
            )
            : <span key={i}>{item.icon}</span>
        )}
      </div>
      <p style={{ fontSize: 12, color: T.textMuted, lineHeight: 1.6, margin: 0 }}>
        Shopfloor will open your default browser. Sign in and return — your session token is stored in the OS keychain automatically.
      </p>
      <button
        onClick={() => { void handleConnect() }}
        disabled={connecting}
        style={{
          ...PRIMARY_BTN, width: '100%', justifyContent: 'center',
          opacity: connecting ? 0.7 : 1, display: 'flex', alignItems: 'center', gap: 7
        }}
      >
        {connecting ? 'Waiting for browser…' : 'Sign in with provider'}
        {!connecting && <Globe size={13} />}
      </button>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button onClick={onCancel} style={GHOST_BTN}>Cancel</button>
      </div>
    </div>
  )
}

function ConfigureForm({ provider, onDone }: { provider: ProviderDef; onDone: () => void }): React.JSX.Element {
  if (provider.authType === 'url')    return <UrlConfigForm onSave={onDone} onCancel={onDone} />
  if (provider.authType === 'apikey') return (
    <ApiKeyForm
      keyPrefix={provider.id === 'anthropic' ? 'sk-ant-' : 'sk-'}
      onSave={onDone} onCancel={onDone}
      variant={provider.status === 'connected' ? 'configured' : 'unconfigured'}
    />
  )
  return <OAuthForm variant={provider.status === 'connected' ? 'connected' : 'disconnected'} onCancel={onDone} />
}

// ---------------------------------------------------------------------------
// Shared button styles
// ---------------------------------------------------------------------------

const BASE_BTN: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 5,
  padding: '6px 13px', borderRadius: T.radius, fontSize: 12, fontWeight: 500,
  cursor: 'pointer', border: 'none', fontFamily: T.font, whiteSpace: 'nowrap' as const
}
const PRIMARY_BTN: React.CSSProperties = { ...BASE_BTN, backgroundColor: T.accent, color: '#fff' }
const OUTLINE_BTN: React.CSSProperties = { ...BASE_BTN, backgroundColor: 'transparent', border: `1px solid ${T.border}`, color: T.textMuted }
const GHOST_BTN:   React.CSSProperties = { ...BASE_BTN, backgroundColor: 'transparent', color: T.textMuted }

// ---------------------------------------------------------------------------
// VARIANT A — Dense Table + Right Drawer (Linear-inspired)
// ---------------------------------------------------------------------------

function VariantA(): React.JSX.Element {
  const [configuring, setConfiguring] = React.useState<ProviderDef | null>(null)

  return (
    <div style={{
      minHeight: '100vh', backgroundColor: T.bg, fontFamily: T.font, color: T.text,
      display: 'flex', flexDirection: 'column'
    }}>
      {/* Top bar */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 24px', height: 48, borderBottom: `1px solid ${T.border}`,
        backgroundColor: T.surface
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Settings size={14} style={{ color: T.textFaint }} />
          <span style={{ fontSize: 13, fontWeight: 600 }}>Settings</span>
          <span style={{ color: T.border, fontSize: 14 }}>/</span>
          <span style={{ fontSize: 13, color: T.textMuted }}>Providers</span>
        </div>
      </div>

      <div style={{ display: 'flex', flex: 1 }}>
        {/* Left nav */}
        <div style={{
          width: 200, flexShrink: 0, padding: '16px 0',
          borderRight: `1px solid ${T.border}`, backgroundColor: T.surface
        }}>
          {(['Providers', 'Appearance', 'About'] as const).map((item, i) => (
            <button key={item} style={{
              display: 'flex', alignItems: 'center', gap: 9, width: '100%',
              padding: '7px 16px', background: 'none', border: 'none',
              cursor: 'pointer', textAlign: 'left', fontSize: 13, fontFamily: T.font,
              color: i === 0 ? T.text : T.textFaint,
              fontWeight: i === 0 ? 500 : 400,
              borderLeft: i === 0 ? `2px solid ${T.accent}` : '2px solid transparent'
            }}>
              {item === 'Providers' && <Server size={13} />}
              {item === 'Appearance' && <Sparkles size={13} />}
              {item === 'About' && <Bot size={13} />}
              {item}
            </button>
          ))}
        </div>

        {/* Table */}
        <div style={{ flex: 1, padding: '24px 32px', maxWidth: 760 }}>
          <div style={{ marginBottom: 20 }}>
            <h1 style={{ fontSize: 15, fontWeight: 600, margin: '0 0 4px' }}>Providers</h1>
            <p style={{ fontSize: 12, color: T.textMuted, margin: 0 }}>
              Configure AI providers. API keys and tokens are stored in the OS keychain — never on disk.
            </p>
          </div>

          <div style={{ border: `1px solid ${T.border}`, borderRadius: T.radiusLg, overflow: 'hidden' }}>
            {PROVIDERS.map((p, i) => (
              <ProviderRowA key={p.id} provider={p} last={i === PROVIDERS.length - 1} onConfigure={() => setConfiguring(p)} />
            ))}
          </div>
        </div>
      </div>

      {/* Right drawer */}
      {configuring && (
        <>
          <div
            style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.4)', zIndex: 40 }}
            onClick={() => setConfiguring(null)}
          />
          <div style={{
            position: 'fixed', right: 0, top: 0, bottom: 0, width: 400, zIndex: 50,
            backgroundColor: T.surface, borderLeft: `1px solid ${T.border}`,
            display: 'flex', flexDirection: 'column'
          }}>
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '0 20px', height: 52, borderBottom: `1px solid ${T.border}`, flexShrink: 0
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <ProviderIcon icon={configuring.icon} status={configuring.status} />
                <div>
                  <p style={{ fontSize: 13, fontWeight: 600, margin: 0 }}>{configuring.label}</p>
                  <p style={{ fontSize: 11, color: T.textFaint, margin: '1px 0 0' }}>{configuring.description}</p>
                </div>
              </div>
              <button onClick={() => setConfiguring(null)} style={GHOST_BTN}>
                <X size={15} />
              </button>
            </div>
            <div style={{ padding: 24, flex: 1, overflowY: 'auto' }}>
              <ConfigureForm provider={configuring} onDone={() => setConfiguring(null)} />
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function ProviderRowA({ provider, last, onConfigure }: { provider: ProviderDef; last: boolean; onConfigure: () => void }): React.JSX.Element {
  const [hovered, setHovered] = React.useState(false)
  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex', alignItems: 'center', gap: 14, padding: '12px 16px',
        borderBottom: last ? 'none' : `1px solid ${T.border}`,
        backgroundColor: hovered ? T.surfaceHover : T.surface, transition: 'background 0.1s'
      }}
    >
      <ProviderIcon icon={provider.icon} status={provider.status} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
          <span style={{ fontSize: 13, fontWeight: 500 }}>{provider.label}</span>
          <TypeBadge type={provider.type} />
        </div>
        <span style={{ fontSize: 11, color: T.textFaint }}>{provider.statusText}</span>
      </div>
      <StatusDot status={provider.status} />
      <button onClick={onConfigure} style={OUTLINE_BTN}>
        Configure <ChevronRight size={11} />
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// VARIANT B — Integration Cards (Vercel-inspired)
// ---------------------------------------------------------------------------

function VariantB(): React.JSX.Element {
  const [configuring, setConfiguring] = React.useState<ProviderDef | null>(null)

  const groups: { label: string; items: ProviderDef[] }[] = [
    { label: 'Local', items: PROVIDERS.filter(p => p.type === 'local') },
    { label: 'API Providers', items: PROVIDERS.filter(p => p.type === 'api') },
    { label: 'Subscriptions', items: PROVIDERS.filter(p => p.type === 'subscription') }
  ]

  return (
    <div style={{ minHeight: '100vh', backgroundColor: T.bg, fontFamily: T.font, color: T.text }}>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '40px 32px' }}>
        <div style={{ marginBottom: 36 }}>
          <h1 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 6px', letterSpacing: '-0.3px' }}>Providers</h1>
          <p style={{ fontSize: 13, color: T.textMuted, margin: 0 }}>
            Connect AI providers. Keys are stored in your OS keychain and never sent off-device.
          </p>
        </div>

        {groups.map(group => (
          <div key={group.label} style={{ marginBottom: 36 }}>
            <p style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', color: T.textFaint, marginBottom: 14 }}>
              {group.label}
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
              {group.items.map(p => <ProviderCardB key={p.id} provider={p} onConfigure={() => setConfiguring(p)} />)}
            </div>
          </div>
        ))}
      </div>

      {/* Centered modal */}
      {configuring && (
        <>
          <div
            style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 40 }}
            onClick={() => setConfiguring(null)}
          />
          <div
            style={{
              position: 'fixed', top: '50%', left: '50%',
              transform: 'translate(-50%,-50%)', width: 460, zIndex: 50,
              backgroundColor: T.surface, border: `1px solid ${T.border}`,
              borderRadius: T.radiusLg, boxShadow: '0 24px 64px rgba(0,0,0,0.5)',
              overflow: 'hidden'
            }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '16px 20px', borderBottom: `1px solid ${T.border}`
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <ProviderIcon icon={configuring.icon} status={configuring.status} />
                <span style={{ fontSize: 14, fontWeight: 600 }}>{configuring.label}</span>
              </div>
              <button onClick={() => setConfiguring(null)} style={GHOST_BTN}><X size={14} /></button>
            </div>
            <div style={{ padding: 24 }}>
              <ConfigureForm provider={configuring} onDone={() => setConfiguring(null)} />
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function ProviderCardB({ provider, onConfigure }: { provider: ProviderDef; onConfigure: () => void }): React.JSX.Element {
  const [hovered, setHovered] = React.useState(false)
  const isConnected = provider.status === 'connected'

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex', flexDirection: 'column', gap: 12, padding: '18px',
        backgroundColor: hovered ? T.surfaceHover : T.surface,
        border: `1px solid ${hovered ? T.accent : T.border}`,
        borderRadius: T.radiusLg, transition: 'all 0.15s', cursor: 'default'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <span style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          width: 40, height: 40, borderRadius: T.radiusLg,
          backgroundColor: T.surfaceRaised, border: `1px solid ${T.border}`,
          color: isConnected ? T.accent : T.textFaint
        }}>
          {React.cloneElement(provider.icon as React.ReactElement<{ size?: number }>, { size: 18 })}
        </span>
        <StatusBadge status={provider.status} text={
          provider.status === 'connected' ? 'Connected' :
          provider.status === 'unconfigured' ? 'Not set up' : 'Offline'
        } />
      </div>

      <div>
        <p style={{ fontSize: 13, fontWeight: 600, margin: '0 0 4px' }}>{provider.label}</p>
        <p style={{ fontSize: 11, color: T.textFaint, margin: 0, lineHeight: 1.5 }}>{provider.description}</p>
      </div>

      <div style={{ marginTop: 'auto', paddingTop: 4 }}>
        {isConnected ? (
          <button onClick={onConfigure} style={GHOST_BTN}>
            Manage <ChevronRight size={11} />
          </button>
        ) : (
          <button onClick={onConfigure} style={PRIMARY_BTN}>
            Connect <ArrowRight size={11} />
          </button>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// VARIANT C — Master-Detail Split (Raycast / VS Code-inspired)
// ---------------------------------------------------------------------------

function VariantC(): React.JSX.Element {
  const [selected, setSelected] = React.useState<ProviderDef>(PROVIDERS[0])

  return (
    <div style={{
      minHeight: '100vh', backgroundColor: T.bg, fontFamily: T.font, color: T.text,
      display: 'flex', flexDirection: 'column'
    }}>
      {/* Top bar */}
      <div style={{
        display: 'flex', alignItems: 'center', padding: '0 20px', height: 44,
        borderBottom: `1px solid ${T.border}`, backgroundColor: T.surface, flexShrink: 0
      }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>Settings — Providers</span>
      </div>

      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        {/* Left sidebar */}
        <div style={{
          width: 220, flexShrink: 0, borderRight: `1px solid ${T.border}`,
          backgroundColor: T.surface, overflowY: 'auto', padding: '8px 0'
        }}>
          {PROVIDERS.map(p => (
            <SidebarRow
              key={p.id}
              provider={p}
              selected={selected.id === p.id}
              onSelect={() => setSelected(p)}
            />
          ))}
        </div>

        {/* Detail panel */}
        <DetailPanel provider={selected} key={selected.id} />
      </div>
    </div>
  )
}

function SidebarRow({ provider, selected, onSelect }: {
  provider: ProviderDef; selected: boolean; onSelect: () => void
}): React.JSX.Element {
  return (
    <button
      onClick={onSelect}
      style={{
        display: 'flex', alignItems: 'center', gap: 10, width: '100%',
        padding: '8px 14px', background: selected ? T.surfaceHover : 'none',
        border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: T.font,
        borderLeft: selected ? `2px solid ${T.accent}` : '2px solid transparent',
        transition: 'background 0.1s'
      }}
    >
      <span style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: 28, height: 28, borderRadius: T.radius, flexShrink: 0,
        backgroundColor: T.surfaceRaised, border: `1px solid ${T.border}`,
        color: provider.status === 'connected' ? T.accent : T.textFaint
      }}>
        {React.cloneElement(provider.icon as React.ReactElement<{ size?: number }>, { size: 13 })}
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ fontSize: 12, fontWeight: selected ? 500 : 400, color: selected ? T.text : T.textMuted, margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {provider.label}
        </p>
      </div>
      <StatusDot status={provider.status} />
    </button>
  )
}

function DetailPanel({ provider }: { provider: ProviderDef }): React.JSX.Element {
  const [done, setDone] = React.useState(false)

  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: '28px 36px', maxWidth: 560 }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, marginBottom: 24 }}>
        <span style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          width: 44, height: 44, borderRadius: T.radiusLg, flexShrink: 0,
          backgroundColor: T.surfaceRaised, border: `1px solid ${T.border}`,
          color: provider.status === 'connected' ? T.accent : T.textFaint
        }}>
          {React.cloneElement(provider.icon as React.ReactElement<{ size?: number }>, { size: 20 })}
        </span>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <h2 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>{provider.label}</h2>
            <TypeBadge type={provider.type} />
            <StatusBadge status={provider.status} text={provider.statusText} />
          </div>
          <p style={{ fontSize: 12, color: T.textMuted, margin: 0, lineHeight: 1.5 }}>{provider.description}</p>
        </div>
      </div>

      <div style={{ height: 1, backgroundColor: T.border, marginBottom: 24 }} />

      {/* Config form */}
      <div style={{ marginBottom: 24 }}>
        <p style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: T.textFaint, marginBottom: 16 }}>
          Configuration
        </p>
        {done ? (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px',
            backgroundColor: T.successSubtle, border: `1px solid ${T.successBorder}`,
            borderRadius: T.radius
          }}>
            <CheckCircle2 size={14} style={{ color: T.success }} />
            <span style={{ fontSize: 12, color: T.success }}>Saved successfully</span>
            <button onClick={() => setDone(false)} style={{ ...GHOST_BTN, marginLeft: 'auto', fontSize: 11 }}>Edit</button>
          </div>
        ) : (
          <ConfigureForm provider={provider} onDone={() => setDone(true)} />
        )}
      </div>

      {/* Connected models (if any) */}
      {provider.models && provider.models.length > 0 && (
        <>
          <div style={{ height: 1, backgroundColor: T.border, marginBottom: 24 }} />
          <div>
            <p style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: T.textFaint, marginBottom: 12 }}>
              Available models
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {provider.models.map(m => (
                <div key={m} style={{
                  display: 'flex', alignItems: 'center', gap: 10,
                  padding: '8px 12px', borderRadius: T.radius,
                  backgroundColor: T.surfaceRaised, border: `1px solid ${T.border}`
                }}>
                  <Zap size={11} style={{ color: T.accent, flexShrink: 0 }} />
                  <span style={{ fontSize: 12, fontFamily: T.fontMono }}>{m}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Floating prototype switcher
// ---------------------------------------------------------------------------

type VariantKey = 'A' | 'B' | 'C'
const VARIANT_NAMES: Record<VariantKey, string> = {
  A: 'A — Dense Table (Linear)',
  B: 'B — Card Grid (Vercel)',
  C: 'C — Master-Detail (Raycast)'
}
const VARIANTS: VariantKey[] = ['A', 'B', 'C']

function PrototypeSwitcher({ current, onChange }: { current: VariantKey; onChange: (v: VariantKey) => void }): React.JSX.Element {
  React.useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      if (['input','textarea'].includes((e.target as HTMLElement)?.tagName?.toLowerCase())) return
      if (e.key === 'ArrowLeft') onChange(VARIANTS[(VARIANTS.indexOf(current) - 1 + 3) % 3])
      if (e.key === 'ArrowRight') onChange(VARIANTS[(VARIANTS.indexOf(current) + 1) % 3])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [current, onChange])

  const prev = VARIANTS[(VARIANTS.indexOf(current) - 1 + 3) % 3]
  const next = VARIANTS[(VARIANTS.indexOf(current) + 1) % 3]

  return (
    <div style={{
      position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)',
      display: 'flex', alignItems: 'center', gap: 4, zIndex: 9999,
      backgroundColor: '#18181B', border: '1px solid #3F3F46',
      borderRadius: 24, padding: '5px 6px', boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
      fontFamily: T.font
    }}>
      <button
        onClick={() => onChange(prev)}
        style={{ ...GHOST_BTN, padding: '4px 10px', fontSize: 11, color: '#71717A' }}
      >
        ← {prev}
      </button>
      <span style={{
        fontSize: 12, fontWeight: 600, color: '#F4F4F5',
        padding: '4px 14px', backgroundColor: '#27272A', borderRadius: 20
      }}>
        {VARIANT_NAMES[current]}
      </span>
      <button
        onClick={() => onChange(next)}
        style={{ ...GHOST_BTN, padding: '4px 10px', fontSize: 11, color: '#71717A' }}
      >
        {next} →
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Combined switcher story
// ---------------------------------------------------------------------------

function AllVariants(): React.JSX.Element {
  const [variant, setVariant] = React.useState<VariantKey>('A')
  return (
    <>
      {variant === 'A' && <VariantA />}
      {variant === 'B' && <VariantB />}
      {variant === 'C' && <VariantC />}
      <PrototypeSwitcher current={variant} onChange={setVariant} />
    </>
  )
}

// ---------------------------------------------------------------------------
// Meta + stories
// ---------------------------------------------------------------------------

const meta: Meta = {
  title: 'Sprint4/ProviderSettings-V2',
  parameters: { layout: 'fullscreen', backgrounds: { default: 'dark' } }
}
export default meta

export const Comparison: StoryObj = {
  name: '⚡ All Variants (← → to switch)',
  render: () => <AllVariants />
}

export const VariantAStory: StoryObj = {
  name: 'A — Dense Table (Linear-style)',
  render: () => <VariantA />
}

export const VariantBStory: StoryObj = {
  name: 'B — Card Grid (Vercel-style)',
  render: () => <VariantB />
}

export const VariantCStory: StoryObj = {
  name: 'C — Master-Detail (Raycast-style)',
  render: () => <VariantC />
}

export const AllProvidersConnected: StoryObj = {
  name: 'B — All Providers Connected',
  render: () => {
    function VariantBAllOn(): React.JSX.Element {
      const [configuring, setConfiguring] = React.useState<ProviderDef | null>(null)
      const groups: { label: string; items: ProviderDef[] }[] = [
        { label: 'Local', items: PROVIDERS_ALL_ON.filter(p => p.type === 'local') },
        { label: 'API Providers', items: PROVIDERS_ALL_ON.filter(p => p.type === 'api') },
        { label: 'Subscriptions', items: PROVIDERS_ALL_ON.filter(p => p.type === 'subscription') }
      ]
      return (
        <div style={{ minHeight: '100vh', backgroundColor: T.bg, fontFamily: T.font, color: T.text }}>
          <div style={{ maxWidth: 900, margin: '0 auto', padding: '40px 32px' }}>
            <div style={{ marginBottom: 36 }}>
              <h1 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 6px', letterSpacing: '-0.3px' }}>Providers</h1>
              <p style={{ fontSize: 13, color: T.textMuted, margin: 0 }}>All 6 providers connected. Keys stored in OS keychain.</p>
            </div>
            {groups.map(group => (
              <div key={group.label} style={{ marginBottom: 36 }}>
                <p style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', color: T.textFaint, marginBottom: 14 }}>{group.label}</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
                  {group.items.map(p => <ProviderCardB key={p.id} provider={p} onConfigure={() => setConfiguring(p)} />)}
                </div>
              </div>
            ))}
          </div>
          {configuring && (
            <>
              <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 40 }} onClick={() => setConfiguring(null)} />
              <div style={{ position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', width: 460, zIndex: 50, backgroundColor: T.surface, border: `1px solid ${T.border}`, borderRadius: T.radiusLg, boxShadow: '0 24px 64px rgba(0,0,0,0.5)', overflow: 'hidden' }} onClick={e => e.stopPropagation()}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: `1px solid ${T.border}` }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <ProviderIcon icon={configuring.icon} status={configuring.status} />
                    <span style={{ fontSize: 14, fontWeight: 600 }}>{configuring.label}</span>
                  </div>
                  <button onClick={() => setConfiguring(null)} style={GHOST_BTN}><X size={14} /></button>
                </div>
                <div style={{ padding: 24 }}>
                  <ConfigureForm provider={configuring} onDone={() => setConfiguring(null)} />
                </div>
              </div>
            </>
          )}
        </div>
      )
    }
    return <VariantBAllOn />
  }
}
