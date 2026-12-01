/**
 * THROWAWAY DESIGN — not for production
 *
 * What this shows: Provider settings slide-in sheet (S4-05).
 *   - 560px wide sheet, no border radius, left nav + content area
 *   - 6 providers: Ollama (URL), Anthropic API (key), Claude Code (OAuth),
 *     OpenAI API (key), ChatGPT (OAuth), Cursor (OAuth)
 *   - Each provider row: brand icon · name · status pill + subscription badge · Configure
 *   - Modals: custom overlay primitives (480px, no Dialog dependency)
 *
 * Key decisions:
 *   - Custom ModalOverlay/Header/Body/Footer — Dialog is 400px and can't host an icon
 *     in the title bar. These primitives give full layout control at 480px.
 *   - Provider icon in modal header chrome — no duplicate name in body.
 *   - Two distinct configure-modal patterns: API-key and OAuth.
 *     API-key: masked input + test button with inline result.
 *     OAuth: single "Connect via Browser" button that opens browser OAuth flow.
 *   - Credential storage is always OS keychain (safeStorage) — never the config file.
 *
 * Open questions for the engineer:
 *   - OAuth flow: open system browser vs. embedded Electron BrowserView?
 *     System browser is simpler and more trustworthy; embedded keeps UX in-app.
 *   - Should "ChatGPT" be labelled "OpenAI ChatGPT" to distinguish from "OpenAI API"?
 *   - How do we detect an OAuth token is expired? Poll on startup, or only on use?
 */

import type { Meta, StoryObj } from '@storybook/react'
import React from 'react'
import {
  CheckCircle2, XCircle, Eye, EyeOff, X,
  Server, Bot, Terminal, Cpu, Sparkles, MessageSquare,
  ChevronRight, Lock, Globe, ArrowRight, ShieldCheck
} from 'lucide-react'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'

// ---------------------------------------------------------------------------
// Design tokens
// ---------------------------------------------------------------------------
const SHEET_WIDTH = 560
const NAV_WIDTH = 148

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
  icon: React.ReactNode
  iconBg: string
  iconColor: string
  status: ProviderStatus
  statusText: string
  authType: AuthType
  isSubscription?: boolean
  connectedAs?: string
}

// ---------------------------------------------------------------------------
// Status pill
// ---------------------------------------------------------------------------

function StatusPill({ status }: { status: ProviderStatus }): React.JSX.Element {
  const cfg = {
    connected:    { label: 'Connected',   dot: 'var(--color-success)', bg: 'color-mix(in srgb, var(--color-success) 12%, transparent)',  text: 'var(--color-success)' },
    unconfigured: { label: 'Setup needed', dot: 'var(--color-warning)', bg: 'color-mix(in srgb, var(--color-warning) 12%, transparent)', text: 'var(--color-warning)' },
    offline:      { label: 'Offline',     dot: 'var(--color-error)',   bg: 'color-mix(in srgb, var(--color-error) 12%, transparent)',    text: 'var(--color-error)' }
  }[status]

  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full text-xs font-medium shrink-0 whitespace-nowrap"
      style={{ backgroundColor: cfg.bg, color: cfg.text, padding: '3px 8px' }}
    >
      <span className="rounded-full shrink-0" style={{ width: 5, height: 5, backgroundColor: cfg.dot, display: 'inline-block' }} />
      {cfg.label}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Provider icon container — 36×36 rounded square with brand bg
// ---------------------------------------------------------------------------

function ProviderIcon({ icon, bg, color }: { icon: React.ReactNode; bg: string; color: string }): React.JSX.Element {
  return (
    <span
      className="inline-flex items-center justify-center rounded-lg shrink-0"
      style={{ width: 36, height: 36, backgroundColor: bg, color }}
    >
      {icon}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Provider row
// ---------------------------------------------------------------------------

function ProviderRow({
  provider,
  onConfigure
}: {
  provider: ProviderDef
  onConfigure: (id: string) => void
}): React.JSX.Element {
  const [hovered, setHovered] = React.useState(false)

  return (
    <div
      className="flex items-center gap-4 border-b last:border-b-0 cursor-default transition-colors"
      style={{
        padding: '16px 20px',
        borderColor: 'var(--color-border)',
        backgroundColor: hovered ? 'var(--color-bg-subtle)' : 'transparent'
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <ProviderIcon icon={provider.icon} bg={provider.iconBg} color={provider.iconColor} />

      <div className="flex-1 min-w-0">
        <span className="text-sm font-semibold text-text leading-none block">{provider.label}</span>
        <div className="flex items-center gap-2 mt-1.5">
          <StatusPill status={provider.status} />
          {provider.isSubscription === true && (
            <span
              className="text-xs font-medium rounded px-1.5 py-px shrink-0 whitespace-nowrap"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--color-accent) 10%, transparent)',
                color: 'var(--color-accent)',
                border: '1px solid color-mix(in srgb, var(--color-accent) 25%, transparent)'
              }}
            >
              Subscription
            </span>
          )}
        </div>
        <p className="text-xs text-text-muted mt-1 truncate leading-relaxed">{provider.description}</p>
      </div>

      <Button
        variant="outline"
        size="sm"
        onClick={() => onConfigure(provider.id)}
        className="shrink-0"
        style={{ paddingLeft: 16, paddingRight: 12 }}
        rightIcon={<ChevronRight size={12} />}
      >
        Configure
      </Button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Custom modal primitives — full layout control, no Dialog dependency
// ---------------------------------------------------------------------------

function ModalOverlay({
  open,
  onClose,
  width = 480,
  children
}: {
  open: boolean
  onClose: () => void
  width?: number
  children: React.ReactNode
}): React.JSX.Element | null {
  if (!open) return null
  return (
    <>
      <div
        className="fixed inset-0 z-50"
        style={{ backgroundColor: 'rgba(0, 0, 0, 0.45)' }}
        onClick={onClose}
      />
      <div
        className="fixed z-50 overflow-hidden"
        style={{
          width,
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          backgroundColor: 'var(--color-bg)',
          border: '1px solid var(--color-border)',
          borderRadius: 12,
          boxShadow: '0 20px 60px rgba(0, 0, 0, 0.25)'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </>
  )
}

function ModalHeader({
  icon,
  iconBg,
  iconColor,
  title,
  onClose
}: {
  icon: React.ReactNode
  iconBg: string
  iconColor: string
  title: string
  onClose: () => void
}): React.JSX.Element {
  return (
    <div
      className="flex items-center justify-between"
      style={{ padding: '14px 20px', borderBottom: '1px solid var(--color-border)' }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span
          className="inline-flex items-center justify-center rounded-lg shrink-0"
          style={{ width: 32, height: 32, backgroundColor: iconBg, color: iconColor }}
        >
          {icon}
        </span>
        <h2 className="text-sm font-semibold text-text">{title}</h2>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="inline-flex items-center justify-center rounded-md transition-colors hover:bg-bg-subtle shrink-0 ml-3"
        style={{ width: 28, height: 28, color: 'var(--color-text-muted)' }}
        aria-label="Close"
      >
        <X size={14} />
      </button>
    </div>
  )
}

function ModalBody({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div style={{ padding: '20px 24px' }}>{children}</div>
}

function ModalFooter({
  left,
  right
}: {
  left?: React.ReactNode
  right: React.ReactNode
}): React.JSX.Element {
  return (
    <div
      className="flex items-center justify-between"
      style={{ padding: '14px 20px', borderTop: '1px solid var(--color-border)' }}
    >
      <div className="flex items-center">{left ?? null}</div>
      <div className="flex items-center gap-2">{right}</div>
    </div>
  )
}

/** Keychain security callout */
function KeychainNote(): React.JSX.Element {
  return (
    <div
      className="flex items-start gap-2.5 rounded-lg px-3.5 py-3 text-xs"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--color-accent) 7%, transparent)',
        border: '1px solid color-mix(in srgb, var(--color-accent) 20%, transparent)',
        color: 'var(--color-text-muted)'
      }}
    >
      <ShieldCheck size={14} className="shrink-0 mt-0.5" style={{ color: 'var(--color-accent)' }} />
      <span>Encrypted by your OS keychain (same as VS Code). Never written to disk or sent to Shopfloor's servers.</span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// URL config modal (Ollama)
// ---------------------------------------------------------------------------

function UrlConfigModal({
  open,
  onClose
}: {
  open: boolean
  onClose: () => void
}): React.JSX.Element {
  const [url, setUrl] = React.useState('http://localhost:11434')
  const [testState, setTestState] = React.useState<TestState>('idle')

  async function handleTest(): Promise<void> {
    setTestState('testing')
    await new Promise((r) => setTimeout(r, 900))
    setTestState('success')
  }

  return (
    <ModalOverlay open={open} onClose={onClose}>
      <ModalHeader
        icon={<Server size={16} />}
        iconBg={BRAND.ollama.bg}
        iconColor={BRAND.ollama.color}
        title="Configure Ollama"
        onClose={onClose}
      />
      <ModalBody>
        <p className="text-xs leading-relaxed mb-5" style={{ color: 'var(--color-text-muted)' }}>
          Run models locally — no API key required. Ollama must be running on your machine to connect.
        </p>
        <div className="space-y-4">
          <Input
            label="Base URL"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            hint="Default: http://localhost:11434"
          />
          <div
            className="flex items-start gap-2.5 rounded-lg px-3.5 py-3 text-xs"
            style={{
              backgroundColor: 'var(--color-bg-subtle)',
              border: '1px solid var(--color-border)',
              color: 'var(--color-text-muted)'
            }}
          >
            <Server size={13} className="shrink-0 mt-0.5" />
            <span>
              Start Ollama with{' '}
              <code
                className="font-mono rounded px-1 py-px"
                style={{ backgroundColor: 'var(--color-bg)', color: 'var(--color-text)' }}
              >
                ollama serve
              </code>
              {' '}before testing. Available models will appear in the pipeline editor.
            </span>
          </div>
        </div>
      </ModalBody>
      <ModalFooter
        left={
          testState === 'idle' ? (
            <Button variant="ghost" size="sm" onClick={() => { void handleTest() }}>
              Test connection
            </Button>
          ) : testState === 'testing' ? (
            <Button variant="ghost" size="sm" loading>Testing…</Button>
          ) : testState === 'success' ? (
            <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--color-success)' }}>
              <CheckCircle2 size={14} /> 3 models available
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--color-error)' }}>
              <XCircle size={14} /> Could not connect
            </span>
          )
        }
        right={
          <>
            <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
            <Button size="sm" onClick={onClose}>Save</Button>
          </>
        }
      />
    </ModalOverlay>
  )
}

// ---------------------------------------------------------------------------
// API Key modal (Anthropic API, OpenAI API)
// ---------------------------------------------------------------------------

function ApiKeyModal({
  open,
  onClose,
  providerName,
  providerTagline,
  providerIcon,
  providerIconBg,
  providerIconColor,
  keyPrefix,
  docsUrl,
  variant
}: {
  open: boolean
  onClose: () => void
  providerName: string
  providerTagline: string
  providerIcon: React.ReactNode
  providerIconBg: string
  providerIconColor: string
  keyPrefix: string
  docsUrl: string
  variant: 'unconfigured' | 'configured'
}): React.JSX.Element {
  const [showKey, setShowKey] = React.useState(false)
  const [testState, setTestState] = React.useState<TestState>('idle')

  async function handleTest(): Promise<void> {
    setTestState('testing')
    await new Promise((r) => setTimeout(r, 1200))
    setTestState(variant === 'configured' ? 'success' : 'error')
  }

  return (
    <ModalOverlay open={open} onClose={onClose}>
      <ModalHeader
        icon={providerIcon}
        iconBg={providerIconBg}
        iconColor={providerIconColor}
        title={`Configure ${providerName}`}
        onClose={onClose}
      />
      <ModalBody>
        <p className="text-xs leading-relaxed mb-5" style={{ color: 'var(--color-text-muted)' }}>
          {providerTagline}
        </p>
        <div className="space-y-4">
          <Input
            label="API Key"
            type={showKey ? 'text' : 'password'}
            placeholder={`${keyPrefix}…`}
            defaultValue={variant === 'configured' ? `${keyPrefix}••••••••••••••••••••••XzaB` : ''}
            hint={`Get your key at ${docsUrl}`}
            rightIcon={
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="transition-colors"
                style={{ color: 'var(--color-text-muted)' }}
                aria-label={showKey ? 'Hide' : 'Show'}
              >
                {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            }
          />
          <KeychainNote />
        </div>
      </ModalBody>
      <ModalFooter
        left={
          testState === 'idle' ? (
            <Button variant="ghost" size="sm" onClick={() => { void handleTest() }}>
              Test key
            </Button>
          ) : testState === 'testing' ? (
            <Button variant="ghost" size="sm" loading>Testing…</Button>
          ) : testState === 'success' ? (
            <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--color-success)' }}>
              <CheckCircle2 size={14} /> Key is valid
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--color-error)' }}>
              <XCircle size={14} /> Invalid or missing
            </span>
          )
        }
        right={
          <>
            <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
            <Button size="sm" onClick={onClose}>Save key</Button>
          </>
        }
      />
    </ModalOverlay>
  )
}

// ---------------------------------------------------------------------------
// OAuth modal (Claude Code, ChatGPT, Cursor)
// ---------------------------------------------------------------------------

function OAuthModal({
  open,
  onClose,
  providerName,
  providerTagline,
  providerIcon,
  providerIconBg,
  providerIconColor,
  variant
}: {
  open: boolean
  onClose: () => void
  providerName: string
  providerTagline: string
  providerIcon: React.ReactNode
  providerIconBg: string
  providerIconColor: string
  variant: 'disconnected' | 'connected'
}): React.JSX.Element {
  const [connecting, setConnecting] = React.useState(false)
  const [connected, setConnected] = React.useState(variant === 'connected')

  async function handleConnect(): Promise<void> {
    setConnecting(true)
    await new Promise((r) => setTimeout(r, 2000))
    setConnecting(false)
    setConnected(true)
  }

  return (
    <ModalOverlay open={open} onClose={onClose}>
      <ModalHeader
        icon={providerIcon}
        iconBg={providerIconBg}
        iconColor={providerIconColor}
        title={connected ? `${providerName} · Connected` : `Connect ${providerName}`}
        onClose={onClose}
      />
      <ModalBody>
        {connected ? (
          <div className="space-y-4">
            <div
              className="flex items-center gap-4 rounded-xl px-5 py-4"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--color-success) 8%, transparent)',
                border: '1px solid color-mix(in srgb, var(--color-success) 25%, transparent)'
              }}
            >
              <span
                className="inline-flex items-center justify-center rounded-full shrink-0"
                style={{
                  width: 36,
                  height: 36,
                  backgroundColor: 'color-mix(in srgb, var(--color-success) 15%, transparent)',
                  color: 'var(--color-success)'
                }}
              >
                <CheckCircle2 size={20} />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-text">Account connected</p>
                <p className="text-xs text-text-muted mt-0.5 truncate">dan@example.com</p>
              </div>
            </div>
            <div
              className="flex items-start gap-2.5 rounded-lg px-3.5 py-3 text-xs"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--color-accent) 7%, transparent)',
                border: '1px solid color-mix(in srgb, var(--color-accent) 20%, transparent)',
                color: 'var(--color-text-muted)'
              }}
            >
              <ShieldCheck size={14} className="shrink-0 mt-0.5" style={{ color: 'var(--color-accent)' }} />
              <span>Session token is encrypted in the OS keychain. To switch accounts, disconnect first.</span>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Browser flow illustration */}
            <div
              className="flex items-center justify-center gap-3 rounded-xl py-5"
              style={{ backgroundColor: 'var(--color-bg-subtle)', border: '1px solid var(--color-border)' }}
            >
              <div className="flex flex-col items-center gap-1.5">
                <span
                  className="inline-flex items-center justify-center rounded-lg"
                  style={{ width: 36, height: 36, backgroundColor: providerIconBg, color: providerIconColor }}
                >
                  {providerIcon}
                </span>
                <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Shopfloor</span>
              </div>
              <ArrowRight size={16} style={{ color: 'var(--color-text-muted)' }} />
              <div className="flex flex-col items-center gap-1.5">
                <span
                  className="inline-flex items-center justify-center rounded-lg"
                  style={{ width: 36, height: 36, backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)', color: 'var(--color-text-muted)' }}
                >
                  <Globe size={18} />
                </span>
                <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Your browser</span>
              </div>
              <ArrowRight size={16} style={{ color: 'var(--color-text-muted)' }} />
              <div className="flex flex-col items-center gap-1.5">
                <span
                  className="inline-flex items-center justify-center rounded-lg"
                  style={{ width: 36, height: 36, backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)', color: 'var(--color-text-muted)' }}
                >
                  <Lock size={16} />
                </span>
                <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>OS keychain</span>
              </div>
            </div>

            <p className="text-sm leading-relaxed" style={{ color: 'var(--color-text-muted)' }}>
              {providerTagline}. Shopfloor will open your browser — sign in and return here. Your session token is stored in the OS keychain automatically.
            </p>

            <Button
              className="w-full"
              size="md"
              loading={connecting}
              onClick={() => { void handleConnect() }}
              leftIcon={!connecting ? <Globe size={15} /> : undefined}
            >
              {connecting ? 'Waiting for browser…' : `Sign in with ${providerName}`}
            </Button>

            {connecting && (
              <p className="text-xs text-center" style={{ color: 'var(--color-text-muted)' }}>
                Complete sign-in in your browser window, then return here.
              </p>
            )}
          </div>
        )}
      </ModalBody>
      <ModalFooter
        left={
          connected ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConnected(false)}
              style={{ borderColor: 'var(--color-error)', color: 'var(--color-error)' }}
            >
              Disconnect account
            </Button>
          ) : undefined
        }
        right={
          <Button variant="outline" size="sm" onClick={onClose}>
            {connected ? 'Close' : 'Cancel'}
          </Button>
        }
      />
    </ModalOverlay>
  )
}

// ---------------------------------------------------------------------------
// Left navigation
// ---------------------------------------------------------------------------

type SettingsSection = 'providers' | 'appearance' | 'about'

interface NavItem {
  id: SettingsSection
  label: string
  icon: React.ReactNode
}

const NAV_ITEMS: NavItem[] = [
  { id: 'providers', label: 'Providers', icon: <Server size={15} /> },
  { id: 'appearance', label: 'Appearance', icon: <Sparkles size={15} /> },
  { id: 'about', label: 'About', icon: <Bot size={15} /> }
]

function SettingsNav({
  active,
  onSelect
}: {
  active: SettingsSection
  onSelect: (s: SettingsSection) => void
}): React.JSX.Element {
  return (
    <div
      className="flex flex-col shrink-0 h-full pt-4"
      style={{ width: NAV_WIDTH, backgroundColor: 'var(--color-bg-subtle)', borderRight: '1px solid var(--color-border)' }}
    >
      <p className="text-xs font-semibold uppercase tracking-widest text-text-muted px-5 pb-2">General</p>
      <div>
        {NAV_ITEMS.map((item) => {
          const isActive = item.id === active
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className="flex items-center gap-2.5 w-full text-sm transition-colors text-left relative"
              style={{
                padding: '9px 16px 9px 20px',
                color: isActive ? 'var(--color-text)' : 'var(--color-text-muted)',
                fontWeight: isActive ? 600 : 400,
                backgroundColor: isActive ? 'var(--color-bg)' : 'transparent',
                borderLeft: isActive ? '2px solid var(--color-accent)' : '2px solid transparent'
              }}
            >
              <span style={{ color: isActive ? 'var(--color-accent)' : 'inherit' }}>{item.icon}</span>
              <span>{item.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Section content panels
// ---------------------------------------------------------------------------

function ProvidersPanel({ providers, onConfigure }: { providers: ProviderDef[]; onConfigure: (id: string) => void }): React.JSX.Element {
  return (
    <div className="flex flex-col h-full">
      <div className="p-5 border-b shrink-0" style={{ borderColor: 'var(--color-border)' }}>
        <h3 className="text-sm font-semibold text-text">Providers</h3>
        <p className="text-xs text-text-muted mt-1">Configure AI providers and credentials. All keys are stored in the OS keychain.</p>
      </div>
      <div className="flex-1 overflow-y-auto">
        {providers.map((p) => (
          <ProviderRow key={p.id} provider={p} onConfigure={onConfigure} />
        ))}
      </div>
    </div>
  )
}

function PlaceholderPanel({ title, description }: { title: string; description: string }): React.JSX.Element {
  return (
    <div className="flex flex-col h-full">
      <div className="p-5 border-b shrink-0" style={{ borderColor: 'var(--color-border)' }}>
        <h3 className="text-sm font-semibold text-text">{title}</h3>
        <p className="text-xs text-text-muted mt-1">{description}</p>
      </div>
      <div className="flex-1 flex items-center justify-center p-8">
        <p className="text-sm text-text-muted text-center">Coming in a future sprint.</p>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Settings sheet
// ---------------------------------------------------------------------------

function SettingsSheet({
  providers,
  open,
  onClose
}: {
  providers: ProviderDef[]
  open: boolean
  onClose: () => void
}): React.JSX.Element {
  const [section, setSection] = React.useState<SettingsSection>('providers')
  const [configuring, setConfiguring] = React.useState<string | null>(null)

  if (!open) return <></>

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40"
        style={{ backgroundColor: 'rgba(0,0,0,0.3)' }}
        onClick={onClose}
      />

      {/* Sheet — full height, flush right edge, no radius */}
      <div
        className="fixed right-0 top-0 bottom-0 z-50 flex flex-col bg-bg"
        style={{ width: SHEET_WIDTH, borderLeft: '1px solid var(--color-border)' }}
      >
        {/* Top bar */}
        <div
          className="flex items-center justify-between shrink-0 border-b"
          style={{ padding: '0 16px 0 20px', height: 52, borderColor: 'var(--color-border)' }}
        >
          <h2 className="text-sm font-semibold text-text">Settings</h2>
          <button
            onClick={onClose}
            className="inline-flex items-center justify-center rounded-md transition-colors hover:bg-bg-subtle"
            style={{ width: 32, height: 32, color: 'var(--color-text-muted)' }}
            aria-label="Close settings"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body: left nav + content */}
        <div className="flex flex-1 overflow-hidden">
          <SettingsNav active={section} onSelect={setSection} />

          <div className="flex-1 overflow-hidden">
            {section === 'providers' && (
              <ProvidersPanel providers={providers} onConfigure={(id) => setConfiguring(id)} />
            )}
            {section === 'appearance' && (
              <PlaceholderPanel title="Appearance" description="Theme, font size, and display preferences." />
            )}
            {section === 'about' && (
              <PlaceholderPanel title="About" description="Version info, licenses, and release notes." />
            )}
          </div>
        </div>
      </div>

      {/* Configure modals — rendered outside the sheet so they stack above it */}
      <UrlConfigModal open={configuring === 'ollama'} onClose={() => setConfiguring(null)} />
      <ApiKeyModal
        open={configuring === 'anthropic-api'}
        onClose={() => setConfiguring(null)}
        providerName="Anthropic API" providerTagline="Access Claude Opus, Sonnet, and Haiku"
        providerIcon={<Bot size={16} />} providerIconBg={BRAND.anthropic.bg} providerIconColor={BRAND.anthropic.color}
        keyPrefix="sk-ant-" docsUrl="console.anthropic.com" variant="unconfigured"
      />
      <ApiKeyModal
        open={configuring === 'anthropic-api-configured'}
        onClose={() => setConfiguring(null)}
        providerName="Anthropic API" providerTagline="Access Claude Opus, Sonnet, and Haiku"
        providerIcon={<Bot size={16} />} providerIconBg={BRAND.anthropic.bg} providerIconColor={BRAND.anthropic.color}
        keyPrefix="sk-ant-" docsUrl="console.anthropic.com" variant="configured"
      />
      <OAuthModal
        open={configuring === 'claude-code'}
        onClose={() => setConfiguring(null)}
        providerName="Claude Code" providerTagline="Use your Anthropic subscription via the Claude Code CLI"
        providerIcon={<Terminal size={16} />} providerIconBg={BRAND.anthropic.bg} providerIconColor={BRAND.anthropic.color}
        variant="disconnected"
      />
      <OAuthModal
        open={configuring === 'claude-code-connected'}
        onClose={() => setConfiguring(null)}
        providerName="Claude Code" providerTagline="Use your Anthropic subscription via the Claude Code CLI"
        providerIcon={<Terminal size={16} />} providerIconBg={BRAND.anthropic.bg} providerIconColor={BRAND.anthropic.color}
        variant="connected"
      />
      <ApiKeyModal
        open={configuring === 'openai-api'}
        onClose={() => setConfiguring(null)}
        providerName="OpenAI API" providerTagline="Access GPT-4o, o3, and other OpenAI models"
        providerIcon={<Sparkles size={16} />} providerIconBg={BRAND.openai.bg} providerIconColor={BRAND.openai.color}
        keyPrefix="sk-" docsUrl="platform.openai.com/api-keys" variant="unconfigured"
      />
      <OAuthModal
        open={configuring === 'chatgpt'}
        onClose={() => setConfiguring(null)}
        providerName="ChatGPT" providerTagline="Use your ChatGPT Plus or Team subscription"
        providerIcon={<MessageSquare size={16} />} providerIconBg={BRAND.openai.bg} providerIconColor={BRAND.openai.color}
        variant="disconnected"
      />
      <OAuthModal
        open={configuring === 'chatgpt-connected'}
        onClose={() => setConfiguring(null)}
        providerName="ChatGPT" providerTagline="Use your ChatGPT Plus or Team subscription"
        providerIcon={<MessageSquare size={16} />} providerIconBg={BRAND.openai.bg} providerIconColor={BRAND.openai.color}
        variant="connected"
      />
      <OAuthModal
        open={configuring === 'cursor'}
        onClose={() => setConfiguring(null)}
        providerName="Cursor" providerTagline="Run Cursor's background agent via your subscription"
        providerIcon={<Cpu size={16} />} providerIconBg={BRAND.cursor.bg} providerIconColor={BRAND.cursor.color}
        variant="disconnected"
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// App shell wrapper (mimics sidebar layout)
// ---------------------------------------------------------------------------

function Shell({
  providers,
  defaultOpen = true
}: {
  providers: ProviderDef[]
  defaultOpen?: boolean
}): React.JSX.Element {
  const [open, setOpen] = React.useState(defaultOpen)

  return (
    <div className="flex h-screen bg-bg relative overflow-hidden">
      {/* Fake sidebar */}
      <div
        className="shrink-0 flex flex-col h-full"
        style={{
          width: 220,
          backgroundColor: 'var(--color-bg-subtle)',
          borderRight: '1px solid var(--color-border)'
        }}
      >
        <div className="px-4 py-3 border-b" style={{ borderColor: 'var(--color-border)' }}>
          <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">Projects</span>
        </div>
        <div className="flex-1 p-2">
          <div className="px-2 py-2 rounded-md bg-accent-subtle text-accent text-sm font-medium">
            my-project
          </div>
        </div>
        <div className="px-2 py-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
          <button
            onClick={() => setOpen(true)}
            className="flex items-center gap-2.5 w-full rounded-md px-2 py-2 text-sm text-text-muted hover:text-text hover:bg-bg transition-colors"
          >
            <span className="text-xs">⚙</span>
            <span>Settings</span>
          </button>
        </div>
      </div>

      {/* Main content area */}
      <div className="flex-1 flex items-center justify-center">
        <p className="text-sm text-text-muted">
          Click <strong className="text-text">Settings</strong> in the sidebar.
        </p>
      </div>

      <SettingsSheet providers={providers} open={open} onClose={() => setOpen(false)} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Provider data sets
// ---------------------------------------------------------------------------

const BRAND = {
  ollama:   { bg: '#1a1a2e', color: '#a5b4fc' },
  anthropic:{ bg: '#2d1b00', color: '#fb923c' },
  openai:   { bg: '#00231a', color: '#34d399' },
  cursor:   { bg: '#0f0f1a', color: '#818cf8' }
}

function makeProvider(
  id: string,
  label: string,
  description: string,
  icon: React.ReactNode,
  brand: { bg: string; color: string },
  status: ProviderStatus,
  statusText: string,
  authType: AuthType,
  extras?: Partial<ProviderDef>
): ProviderDef {
  return { id, label, description, icon, iconBg: brand.bg, iconColor: brand.color, status, statusText, authType, ...extras }
}

const BASE_PROVIDERS = {
  ollamaOffline: makeProvider('ollama', 'Ollama', 'Run models locally — no API key needed', <Server size={17} />, BRAND.ollama, 'offline', 'Not running — start Ollama to connect', 'url'),
  ollamaOn:      makeProvider('ollama', 'Ollama', 'Run models locally — no API key needed', <Server size={17} />, BRAND.ollama, 'connected', '3 models available · localhost:11434', 'url'),

  anthropicNew:  makeProvider('anthropic-api', 'Anthropic API', 'Access Claude Opus, Sonnet, and Haiku via API key', <Bot size={17} />, BRAND.anthropic, 'unconfigured', 'No API key — add one to use Claude models', 'apikey'),
  anthropicOn:   makeProvider('anthropic-api-configured', 'Anthropic API', 'Access Claude Opus, Sonnet, and Haiku via API key', <Bot size={17} />, BRAND.anthropic, 'connected', 'claude-sonnet-5-5 · claude-haiku-5-5 · 2 more', 'apikey'),

  claudeCodeNew: makeProvider('claude-code', 'Claude Code', 'Sign in with your Anthropic subscription to run the Claude Code CLI', <Terminal size={17} />, BRAND.anthropic, 'unconfigured', 'Not signed in — click Configure to connect', 'oauth', { isSubscription: true }),
  claudeCodeOn:  makeProvider('claude-code-connected', 'Claude Code', 'Sign in with your Anthropic subscription to run the Claude Code CLI', <Terminal size={17} />, BRAND.anthropic, 'connected', 'Signed in as dan@example.com', 'oauth', { isSubscription: true, connectedAs: 'dan@example.com' }),

  openaiNew:     makeProvider('openai-api', 'OpenAI API', 'Access GPT-4o, o3, and other OpenAI models via API key', <Sparkles size={17} />, BRAND.openai, 'unconfigured', 'No API key — add one to use GPT models', 'apikey'),
  openaiOn:      makeProvider('openai-api', 'OpenAI API', 'Access GPT-4o, o3, and other OpenAI models via API key', <Sparkles size={17} />, BRAND.openai, 'connected', 'gpt-4o · gpt-4o-mini · o4-mini · 1 more', 'apikey'),

  chatgptNew:    makeProvider('chatgpt', 'ChatGPT', 'Use your ChatGPT Plus or Team subscription via browser OAuth', <MessageSquare size={17} />, BRAND.openai, 'unconfigured', 'Not signed in — click Configure to connect', 'oauth', { isSubscription: true }),
  chatgptOn:     makeProvider('chatgpt-connected', 'ChatGPT', 'Use your ChatGPT Plus or Team subscription via browser OAuth', <MessageSquare size={17} />, BRAND.openai, 'connected', 'Signed in as dan@example.com', 'oauth', { isSubscription: true, connectedAs: 'dan@example.com' }),

  cursorNew:     makeProvider('cursor', 'Cursor', 'Run Cursor\'s background agent using your Cursor subscription', <Cpu size={17} />, BRAND.cursor, 'unconfigured', 'Not signed in — click Configure to connect', 'oauth', { isSubscription: true }),
  cursorOn:      makeProvider('cursor', 'Cursor', 'Run Cursor\'s background agent using your Cursor subscription', <Cpu size={17} />, BRAND.cursor, 'connected', 'Signed in as dan@example.com', 'oauth', { isSubscription: true, connectedAs: 'dan@example.com' })
}

const PROVIDERS_ALL_UNCONFIGURED: ProviderDef[] = [
  BASE_PROVIDERS.ollamaOffline,
  BASE_PROVIDERS.anthropicNew,
  BASE_PROVIDERS.claudeCodeNew,
  BASE_PROVIDERS.openaiNew,
  BASE_PROVIDERS.chatgptNew,
  BASE_PROVIDERS.cursorNew
]

const PROVIDERS_MIXED: ProviderDef[] = [
  BASE_PROVIDERS.ollamaOn,
  BASE_PROVIDERS.anthropicOn,
  BASE_PROVIDERS.claudeCodeOn,
  BASE_PROVIDERS.openaiNew,
  BASE_PROVIDERS.chatgptOn,
  BASE_PROVIDERS.cursorNew
]

const PROVIDERS_ALL_CONNECTED: ProviderDef[] = [
  BASE_PROVIDERS.ollamaOn,
  BASE_PROVIDERS.anthropicOn,
  BASE_PROVIDERS.claudeCodeOn,
  BASE_PROVIDERS.openaiOn,
  BASE_PROVIDERS.chatgptOn,
  BASE_PROVIDERS.cursorOn
]

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

const meta: Meta = {
  title: 'Sprint4/ProviderSettings',
  parameters: { layout: 'fullscreen' }
}

export default meta

// ---------------------------------------------------------------------------
// Panel stories
// ---------------------------------------------------------------------------

export const AllUnconfigured: StoryObj = {
  name: 'Sheet — all unconfigured',
  render: () => <Shell providers={PROVIDERS_ALL_UNCONFIGURED} />
}

export const AllUnconfiguredDark: StoryObj = {
  name: 'Sheet — all unconfigured (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  render: () => <Shell providers={PROVIDERS_ALL_UNCONFIGURED} />
}

export const MixedStatus: StoryObj = {
  name: 'Sheet — partial setup (3 connected)',
  render: () => <Shell providers={PROVIDERS_MIXED} />
}

export const AllConnected: StoryObj = {
  name: 'Sheet — all connected',
  render: () => <Shell providers={PROVIDERS_ALL_CONNECTED} />
}

export const AllConnectedDark: StoryObj = {
  name: 'Sheet — all connected (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  render: () => <Shell providers={PROVIDERS_ALL_CONNECTED} />
}

// ---------------------------------------------------------------------------
// Individual modal stories
// ---------------------------------------------------------------------------

function ModalFrame({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="bg-bg h-screen flex items-center justify-center">{children}</div>
}

export const ModalOllama: StoryObj = {
  name: 'Modal — Ollama (URL config)',
  render: () => <ModalFrame><UrlConfigModal open onClose={() => {}} /></ModalFrame>
}

export const ModalOllamaDark: StoryObj = {
  name: 'Modal — Ollama (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  render: () => <ModalFrame><UrlConfigModal open onClose={() => {}} /></ModalFrame>
}

export const ModalAnthropicEmpty: StoryObj = {
  name: 'Modal — Anthropic API (no key)',
  render: () => (
    <ModalFrame>
      <ApiKeyModal open onClose={() => {}}
        providerName="Anthropic API" providerTagline="Access Claude Opus, Sonnet, and Haiku"
        providerIcon={<Bot size={16} />} providerIconBg={BRAND.anthropic.bg} providerIconColor={BRAND.anthropic.color}
        keyPrefix="sk-ant-" docsUrl="console.anthropic.com" variant="unconfigured" />
    </ModalFrame>
  )
}

export const ModalAnthropicConfigured: StoryObj = {
  name: 'Modal — Anthropic API (key saved)',
  render: () => (
    <ModalFrame>
      <ApiKeyModal open onClose={() => {}}
        providerName="Anthropic API" providerTagline="Access Claude Opus, Sonnet, and Haiku"
        providerIcon={<Bot size={16} />} providerIconBg={BRAND.anthropic.bg} providerIconColor={BRAND.anthropic.color}
        keyPrefix="sk-ant-" docsUrl="console.anthropic.com" variant="configured" />
    </ModalFrame>
  )
}

export const ModalAnthropicDark: StoryObj = {
  name: 'Modal — Anthropic API (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  render: () => (
    <ModalFrame>
      <ApiKeyModal open onClose={() => {}}
        providerName="Anthropic API" providerTagline="Access Claude Opus, Sonnet, and Haiku"
        providerIcon={<Bot size={16} />} providerIconBg={BRAND.anthropic.bg} providerIconColor={BRAND.anthropic.color}
        keyPrefix="sk-ant-" docsUrl="console.anthropic.com" variant="unconfigured" />
    </ModalFrame>
  )
}

export const ModalOpenAI: StoryObj = {
  name: 'Modal — OpenAI API',
  render: () => (
    <ModalFrame>
      <ApiKeyModal open onClose={() => {}}
        providerName="OpenAI API" providerTagline="Access GPT-4o, o3, and other OpenAI models"
        providerIcon={<Sparkles size={16} />} providerIconBg={BRAND.openai.bg} providerIconColor={BRAND.openai.color}
        keyPrefix="sk-" docsUrl="platform.openai.com/api-keys" variant="unconfigured" />
    </ModalFrame>
  )
}

export const ModalClaudeCodeDisconnected: StoryObj = {
  name: 'Modal — Claude Code (not connected)',
  render: () => (
    <ModalFrame>
      <OAuthModal open onClose={() => {}}
        providerName="Claude Code" providerTagline="Use your Anthropic subscription via the Claude Code CLI"
        providerIcon={<Terminal size={16} />} providerIconBg={BRAND.anthropic.bg} providerIconColor={BRAND.anthropic.color}
        variant="disconnected" />
    </ModalFrame>
  )
}

export const ModalClaudeCodeConnected: StoryObj = {
  name: 'Modal — Claude Code (connected)',
  render: () => (
    <ModalFrame>
      <OAuthModal open onClose={() => {}}
        providerName="Claude Code" providerTagline="Use your Anthropic subscription via the Claude Code CLI"
        providerIcon={<Terminal size={16} />} providerIconBg={BRAND.anthropic.bg} providerIconColor={BRAND.anthropic.color}
        variant="connected" />
    </ModalFrame>
  )
}

export const ModalClaudeCodeDark: StoryObj = {
  name: 'Modal — Claude Code connected (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  render: () => (
    <ModalFrame>
      <OAuthModal open onClose={() => {}}
        providerName="Claude Code" providerTagline="Use your Anthropic subscription via the Claude Code CLI"
        providerIcon={<Terminal size={16} />} providerIconBg={BRAND.anthropic.bg} providerIconColor={BRAND.anthropic.color}
        variant="connected" />
    </ModalFrame>
  )
}

export const ModalChatGPTDisconnected: StoryObj = {
  name: 'Modal — ChatGPT (not connected)',
  render: () => (
    <ModalFrame>
      <OAuthModal open onClose={() => {}}
        providerName="ChatGPT" providerTagline="Use your ChatGPT Plus or Team subscription"
        providerIcon={<MessageSquare size={16} />} providerIconBg={BRAND.openai.bg} providerIconColor={BRAND.openai.color}
        variant="disconnected" />
    </ModalFrame>
  )
}

export const ModalCursorDisconnected: StoryObj = {
  name: 'Modal — Cursor (not connected)',
  render: () => (
    <ModalFrame>
      <OAuthModal open onClose={() => {}}
        providerName="Cursor" providerTagline="Run Cursor's background agent via your subscription"
        providerIcon={<Cpu size={16} />} providerIconBg={BRAND.cursor.bg} providerIconColor={BRAND.cursor.color}
        variant="disconnected" />
    </ModalFrame>
  )
}
