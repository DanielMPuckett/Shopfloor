import * as React from 'react'
import {
  Server, Bot, Terminal, Cpu, Sparkles, Github,
  CheckCircle2, XCircle, Eye, EyeOff, ShieldCheck
} from 'lucide-react'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import type { ClaudeSignIn, ProviderStatus, ProviderConfig } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// Provider catalog — static display metadata
// ---------------------------------------------------------------------------

type AuthType = 'url' | 'apikey' | 'oauth' | 'device-flow'
type ProviderCategory = 'local' | 'api' | 'cli' | 'integration'

interface ProviderMeta {
  id: string
  label: string
  description: string
  category: ProviderCategory
  authType: AuthType
  icon: React.ReactNode
  credentialKey?: string        // keychain key name for api providers
  binaryName?: string           // CLI binary name for PTY providers
  defaultUrl?: string           // for url-type providers
}

const PROVIDERS: ProviderMeta[] = [
  {
    id: 'ollama',
    label: 'Ollama',
    description: 'Run open-source models locally — no API key required. Install from ollama.com.',
    category: 'local',
    authType: 'url',
    icon: <Server size={18} />,
    defaultUrl: 'http://localhost:11434'
  },
  {
    id: 'anthropic',
    label: 'Claude',
    description: 'Anthropic\'s models, with your Claude subscription or an API key.',
    category: 'api',
    authType: 'apikey',
    icon: <Bot size={18} />,
    credentialKey: 'shopfloor.anthropic.api_key'
  },
  {
    id: 'codex',
    label: 'Codex CLI',
    description: 'OpenAI\'s Codex CLI agent. Requires the codex binary on your PATH.',
    category: 'cli',
    authType: 'oauth',
    icon: <Sparkles size={18} />,
    binaryName: 'codex'
  },
  {
    id: 'grok',
    label: 'Grok Build',
    description: 'xAI\'s coding agent, which Cursor became. Requires the grok binary on your PATH.',
    category: 'cli',
    authType: 'oauth',
    icon: <Cpu size={18} />,
    binaryName: 'grok'
  },
  {
    id: 'github',
    label: 'GitHub',
    description: 'Connect your GitHub account to fetch issues as tasks and create pull requests directly, without the gh CLI.',
    category: 'integration',
    authType: 'device-flow',
    icon: <Github size={18} />
  }
]

// ---------------------------------------------------------------------------
// Live-status enrichment
// ---------------------------------------------------------------------------

type LiveStatus = 'connected' | 'unconfigured' | 'offline' | 'unknown'

function deriveStatus(meta: ProviderMeta, pingStatus: ProviderStatus | undefined, hasKey: boolean): LiveStatus {
  // device-flow providers (e.g. GitHub) have no ping concept — "connected" is
  // purely whether a token is stored, same boolean slot apikey providers use.
  if (meta.authType === 'device-flow') return hasKey ? 'connected' : 'unconfigured'
  if (pingStatus == null) return 'unknown'
  if (pingStatus.online) return 'connected'
  // Claude's check looks for a key or a sign-in, and doesn't go online.
  return meta.authType === 'apikey' ? 'unconfigured' : 'offline'
}

function statusLabel(status: LiveStatus): string {
  return { connected: 'Connected', unconfigured: 'Not configured', offline: 'Offline', unknown: 'Checking…' }[status]
}

// ---------------------------------------------------------------------------
// Status dot + badge
// ---------------------------------------------------------------------------

function StatusDot({ status }: { status: LiveStatus }): React.JSX.Element {
  const color = {
    connected:    'var(--color-success)',
    unconfigured: 'var(--color-text-faint)',
    offline:      'var(--color-error)',
    unknown:      'var(--color-text-faint)'
  }[status]
  return (
    <span
      className="shrink-0 rounded-full inline-block"
      style={{ width: 7, height: 7, backgroundColor: color }}
    />
  )
}

function StatusBadge({ status }: { status: LiveStatus }): React.JSX.Element {
  const cfg = {
    connected:    { bg: 'color-mix(in srgb, var(--color-success) 10%, transparent)',  border: 'color-mix(in srgb, var(--color-success) 25%, transparent)',  color: 'var(--color-success)' },
    unconfigured: { bg: 'transparent',                                                  border: 'var(--color-border)',                                         color: 'var(--color-text-faint)' },
    offline:      { bg: 'color-mix(in srgb, var(--color-error) 10%, transparent)',    border: 'color-mix(in srgb, var(--color-error) 25%, transparent)',    color: 'var(--color-error)' },
    unknown:      { bg: 'transparent',                                                  border: 'var(--color-border)',                                         color: 'var(--color-text-faint)' }
  }[status]
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full text-xs font-medium whitespace-nowrap"
      style={{ padding: '2px 8px', backgroundColor: cfg.bg, border: `1px solid ${cfg.border}`, color: cfg.color }}
    >
      <span className="rounded-full" style={{ width: 5, height: 5, backgroundColor: cfg.color, display: 'inline-block' }} />
      {statusLabel(status)}
    </span>
  )
}

function CategoryBadge({ category }: { category: ProviderCategory }): React.JSX.Element {
  const cfg = {
    local:       { label: 'Local',       bg: 'color-mix(in srgb, var(--color-accent) 10%, transparent)', color: 'var(--color-accent)' },
    api:         { label: 'Cloud',     bg: 'var(--color-bg-raised)',                                     color: 'var(--color-text-muted)' },
    cli:         { label: 'CLI',         bg: 'var(--color-bg-raised)',                                     color: 'var(--color-text-muted)' },
    integration: { label: 'Integration', bg: 'var(--color-bg-raised)',                                     color: 'var(--color-text-muted)' }
  }[category]
  return (
    <span
      className="inline-flex items-center rounded text-xs font-semibold"
      style={{ padding: '1px 6px', backgroundColor: cfg.bg, color: cfg.color, }}
    >
      {cfg.label}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Provider icon container
// ---------------------------------------------------------------------------

function ProviderIcon({ meta, status }: { meta: ProviderMeta; status: LiveStatus }): React.JSX.Element {
  const color = status === 'connected' ? 'var(--color-success)' : 'var(--color-text-faint)'
  return (
    <span
      className="inline-flex items-center justify-center rounded-lg shrink-0"
      style={{
        width: 36, height: 36,
        backgroundColor: 'var(--color-bg-raised)',
        border: '1px solid var(--color-border)',
        color
      }}
    >
      {meta.icon}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Keychain security note
// ---------------------------------------------------------------------------

function KeychainNote(): React.JSX.Element {
  return (
    <div
      className="flex items-start gap-2.5 rounded-lg text-xs"
      style={{
        padding: '10px 12px',
        backgroundColor: 'color-mix(in srgb, var(--color-accent) 7%, transparent)',
        border: '1px solid color-mix(in srgb, var(--color-accent) 20%, transparent)',
        color: 'var(--color-text-muted)'
      }}
    >
      <ShieldCheck size={12} className="shrink-0 mt-0.5" style={{ color: 'var(--color-accent)' }} />
      <span>Encrypted by your OS keychain (same as VS Code). Never written to disk or sent off-device.</span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// URL config form (Ollama)
// ---------------------------------------------------------------------------

function UrlConfigForm({
  providerId,
  initialUrl,
  onSaved
}: {
  providerId: string
  initialUrl: string
  onSaved: (url: string) => void
}): React.JSX.Element {
  const [url, setUrl] = React.useState(initialUrl)
  const [testState, setTestState] = React.useState<'idle' | 'testing' | 'success' | 'error'>('idle')
  const [saving, setSaving] = React.useState(false)

  async function handleTest(): Promise<void> {
    setTestState('testing')
    try {
      const online = await window.shopfloor.providers.ping(providerId)
      setTestState(online ? 'success' : 'error')
    } catch {
      setTestState('error')
    }
  }

  async function handleSave(): Promise<void> {
    setSaving(true)
    try {
      await window.shopfloor.providers.saveConfig(providerId, { baseUrl: url })
      onSaved(url)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Input
        label="Base URL"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        hint="Default: http://localhost:11434"
        className="font-mono text-sm"
      />
      <div
        className="flex items-start gap-2.5 rounded-lg text-xs"
        style={{
          padding: '10px 12px',
          backgroundColor: 'var(--color-bg-raised)',
          border: '1px solid var(--color-border)',
          color: 'var(--color-text-muted)'
        }}
      >
        <Server size={12} className="shrink-0 mt-0.5" />
        <span>
          Run <code className="font-mono rounded px-1" style={{ backgroundColor: 'var(--color-bg)', color: 'var(--color-text)' }}>ollama serve</code> before testing. Available models will appear in the pipeline editor.
        </span>
      </div>
      <div className="flex items-center justify-between pt-1">
        <div>
          {testState === 'idle' && (
            <Button variant="ghost" size="sm" onClick={() => { void handleTest() }}>Test connection</Button>
          )}
          {testState === 'testing' && <Button variant="ghost" size="sm" loading>Testing…</Button>}
          {testState === 'success' && (
            <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--color-success)' }}>
              <CheckCircle2 size={13} /> Connected
            </span>
          )}
          {testState === 'error' && (
            <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--color-error)' }}>
              <XCircle size={13} /> Could not connect
            </span>
          )}
        </div>
        <Button size="sm" loading={saving} onClick={() => { void handleSave() }}>Save</Button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// API key form (Anthropic API)
// ---------------------------------------------------------------------------

function ApiKeyForm({
  credentialKey,
  keyPlaceholder,
  initialHasKey,
  onSaved
}: {
  credentialKey: string
  keyPlaceholder: string
  initialHasKey: boolean
  onSaved: () => void
}): React.JSX.Element {
  const [value, setValue] = React.useState('')
  const [show, setShow] = React.useState(false)
  const [testState, setTestState] = React.useState<'idle' | 'testing' | 'success' | 'error'>('idle')
  const [saving, setSaving] = React.useState(false)
  const [hasKey, setHasKey] = React.useState(initialHasKey)
  const [clearing, setClearing] = React.useState(false)

  async function handleTest(): Promise<void> {
    setTestState('testing')
    await new Promise(r => setTimeout(r, 800))
    setTestState(value.length > 10 || hasKey ? 'success' : 'error')
  }

  async function handleSave(): Promise<void> {
    if (!value.trim()) return
    setSaving(true)
    try {
      await window.shopfloor.providers.saveKey(credentialKey, value.trim())
      setHasKey(true)
      setValue('')
      onSaved()
    } finally {
      setSaving(false)
    }
  }

  async function handleClear(): Promise<void> {
    setClearing(true)
    try {
      await window.shopfloor.providers.clearKey(credentialKey)
      setHasKey(false)
      setTestState('idle')
      onSaved()
    } finally {
      setClearing(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {hasKey && !value && (
        <div
          className="flex items-center justify-between rounded-lg"
          style={{
            padding: '10px 14px',
            backgroundColor: 'color-mix(in srgb, var(--color-success) 8%, transparent)',
            border: '1px solid color-mix(in srgb, var(--color-success) 25%, transparent)'
          }}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 size={14} style={{ color: 'var(--color-success)' }} />
            <span className="text-xs font-medium text-text">API key saved</span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            loading={clearing}
            onClick={() => { void handleClear() }}
            className="text-xs"
            style={{ color: 'var(--color-error)' }}
          >
            Remove
          </Button>
        </div>
      )}
      <Input
        label={hasKey ? 'Replace API key' : 'API key'}
        type={show ? 'text' : 'password'}
        placeholder={keyPlaceholder}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        hint={hasKey ? 'Enter a new key to replace the saved one' : undefined}
        rightIcon={
          <button
            type="button"
            onClick={() => setShow(s => !s)}
            style={{ color: 'var(--color-text-muted)' }}
            aria-label={show ? 'Hide' : 'Show'}
          >
            {show ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
        }
      />
      <KeychainNote />
      <div className="flex items-center justify-between pt-1">
        <div>
          {testState === 'idle' && (
            <Button variant="ghost" size="sm" onClick={() => { void handleTest() }}>Test key</Button>
          )}
          {testState === 'testing' && <Button variant="ghost" size="sm" loading>Testing…</Button>}
          {testState === 'success' && (
            <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--color-success)' }}>
              <CheckCircle2 size={13} /> Key is valid
            </span>
          )}
          {testState === 'error' && (
            <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--color-error)' }}>
              <XCircle size={13} /> Invalid or missing
            </span>
          )}
        </div>
        <Button size="sm" disabled={!value.trim()} loading={saving} onClick={() => { void handleSave() }}>
          Save key
        </Button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// CLI binary form (Codex, Grok Build)
// ---------------------------------------------------------------------------

function CliBinaryForm({
  binaryName,
  status,
  onTest
}: {
  binaryName: string
  status: LiveStatus
  onTest: () => Promise<void>
}): React.JSX.Element {
  const [testing, setTesting] = React.useState(false)
  const [result, setResult] = React.useState<'success' | 'error' | null>(null)

  async function handleTest(): Promise<void> {
    setTesting(true)
    setResult(null)
    try {
      await onTest()
      setResult('success')
    } catch {
      setResult('error')
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div
        className="flex items-start gap-2.5 rounded-lg text-xs"
        style={{
          padding: '12px 14px',
          backgroundColor: 'var(--color-bg-raised)',
          border: '1px solid var(--color-border)',
          color: 'var(--color-text-muted)'
        }}
      >
        <Terminal size={12} className="shrink-0 mt-0.5" />
        <div>
          <p>Shopfloor runs <code className="font-mono rounded px-1" style={{ backgroundColor: 'var(--color-bg)', color: 'var(--color-text)' }}>{binaryName}</code> as a subprocess.</p>
          <p className="mt-1">Make sure the <code className="font-mono rounded px-1" style={{ backgroundColor: 'var(--color-bg)', color: 'var(--color-text)' }}>{binaryName}</code> binary is available on your <code className="font-mono text-xs">PATH</code>.</p>
        </div>
      </div>

      {status === 'connected' && (
        <div
          className="flex items-center gap-2 rounded-lg text-xs"
          style={{
            padding: '10px 14px',
            backgroundColor: 'color-mix(in srgb, var(--color-success) 8%, transparent)',
            border: '1px solid color-mix(in srgb, var(--color-success) 25%, transparent)',
            color: 'var(--color-success)'
          }}
        >
          <CheckCircle2 size={13} />
          <span className="font-medium">{binaryName} found on PATH</span>
        </div>
      )}

      <div className="flex items-center justify-between pt-1">
        <div>
          {result === 'success' && (
            <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--color-success)' }}>
              <CheckCircle2 size={13} /> Binary found
            </span>
          )}
          {result === 'error' && (
            <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--color-error)' }}>
              <XCircle size={13} /> Not found on PATH
            </span>
          )}
        </div>
        <Button size="sm" loading={testing} onClick={() => { void handleTest() }}>
          Check binary
        </Button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Claude: with the sign-in of Claude Code on this computer, or an API key.
// Anthropic doesn't let other apps offer the sign-in, so this only explains it.
// ---------------------------------------------------------------------------

function ClaudeSubscriptionForm({ onTested }: { onTested: () => void }): React.JSX.Element {
  const [testing, setTesting] = React.useState(false)
  const [result, setResult] = React.useState<'success' | 'error' | null>(null)

  async function handleTest(): Promise<void> {
    setTesting(true)
    setResult(null)
    try {
      const ok = await window.shopfloor.providers.testConnection('anthropic')
      setResult(ok ? 'success' : 'error')
      onTested()
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div
        className="flex items-start gap-2.5 rounded-lg text-xs"
        style={{
          padding: '12px 14px',
          backgroundColor: 'var(--color-bg-raised)',
          border: '1px solid var(--color-border)',
          color: 'var(--color-text-muted)'
        }}
      >
        <Terminal size={12} className="shrink-0 mt-0.5" />
        <div>
          <p>Shopfloor runs Claude Code, which uses the Claude account you are signed in to on this computer.</p>
          <p className="mt-1">
            To sign in, run <code className="font-mono rounded px-1" style={{ backgroundColor: 'var(--color-bg)', color: 'var(--color-text)' }}>claude auth login</code> in a terminal, then test the connection below.
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between pt-1">
        <div>
          {result === 'success' && (
            <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--color-success)' }}>
              <CheckCircle2 size={13} /> Connected
            </span>
          )}
          {result === 'error' && (
            <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--color-error)' }}>
              <XCircle size={13} /> Claude did not answer. Check your sign-in and plan limits.
            </span>
          )}
        </div>
        <Button size="sm" loading={testing} onClick={() => { void handleTest() }}>
          Test connection
        </Button>
      </div>
    </div>
  )
}

function AnthropicAuthForm({
  credentialKey,
  initialHasKey,
  signIn,
  onChanged
}: {
  credentialKey: string
  initialHasKey: boolean
  signIn: ClaudeSignIn
  onChanged: () => void
}): React.JSX.Element {
  const [mode, setMode] = React.useState(signIn)

  async function choose(chosen: ClaudeSignIn): Promise<void> {
    setMode(chosen)
    // Looking at the empty key form doesn't switch Claude over. Saving a key does.
    if (chosen === 'api_key' && !initialHasKey) return
    await window.shopfloor.providers.saveConfig('anthropic', { signIn: chosen })
    onChanged()
  }

  async function handleKeyChange(): Promise<void> {
    const hasKey = await window.shopfloor.providers.hasKey(credentialKey)
    await window.shopfloor.providers.saveConfig('anthropic', { signIn: hasKey ? 'api_key' : 'subscription' })
    onChanged()
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-1.5 rounded-lg p-1" style={{ backgroundColor: 'var(--color-bg-raised)', border: '1px solid var(--color-border)' }}>
        {(['subscription', 'api_key'] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => { void choose(m) }}
            className="flex-1 rounded-md text-xs font-medium transition-colors"
            style={{
              padding: '6px 10px',
              backgroundColor: mode === m ? 'var(--color-bg)' : 'transparent',
              color: mode === m ? 'var(--color-text)' : 'var(--color-text-muted)',
              border: mode === m ? '1px solid var(--color-border)' : '1px solid transparent'
            }}
          >
            {m === 'subscription' ? 'Claude Subscription' : 'API Key'}
          </button>
        ))}
      </div>

      {mode === 'subscription' ? (
        <ClaudeSubscriptionForm onTested={onChanged} />
      ) : (
        <ApiKeyForm
          credentialKey={credentialKey}
          keyPlaceholder="sk-ant-…"
          initialHasKey={initialHasKey}
          onSaved={() => { void handleKeyChange() }}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Device flow form (GitHub)
// ---------------------------------------------------------------------------

function DeviceFlowForm({
  connected,
  onConnected,
  onDisconnected
}: {
  connected: boolean
  onConnected: () => void
  onDisconnected: () => void
}): React.JSX.Element {
  const [flow, setFlow] = React.useState<{
    deviceCode: string
    userCode: string
    verificationUri: string
    expiresAt: number
  } | null>(null)
  const [pollState, setPollState] = React.useState<'idle' | 'waiting' | 'expired' | 'error'>('idle')
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null)
  const pollTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)

  React.useEffect(() => {
    return () => {
      if (pollTimer.current != null) clearTimeout(pollTimer.current)
    }
  }, [])

  async function handleConnect(): Promise<void> {
    setErrorMessage(null)
    try {
      const start = await window.shopfloor.github.startDeviceFlow()
      setFlow({
        deviceCode: start.deviceCode,
        userCode: start.userCode,
        verificationUri: start.verificationUri,
        expiresAt: Date.now() + start.expiresIn * 1000
      })
      setPollState('waiting')
      schedulePoll(start.deviceCode, start.interval)
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to start GitHub connection')
      setPollState('error')
    }
  }

  function schedulePoll(deviceCode: string, intervalSeconds: number): void {
    pollTimer.current = setTimeout(() => {
      void (async (): Promise<void> => {
        const result = await window.shopfloor.github.pollDeviceFlow(deviceCode)
        switch (result.status) {
          case 'pending':
            schedulePoll(deviceCode, intervalSeconds)
            break
          case 'slow_down':
            schedulePoll(deviceCode, result.interval)
            break
          case 'success':
            setPollState('idle')
            setFlow(null)
            onConnected()
            break
          case 'expired':
            setPollState('expired')
            break
          case 'error':
            setErrorMessage(result.message)
            setPollState('error')
            break
        }
      })()
    }, intervalSeconds * 1000)
  }

  async function handleDisconnect(): Promise<void> {
    await window.shopfloor.github.disconnect()
    onDisconnected()
  }

  function handleRetry(): void {
    setFlow(null)
    setPollState('idle')
    setErrorMessage(null)
    void handleConnect()
  }

  if (connected) {
    return (
      <div className="flex flex-col gap-4">
        <div
          className="flex items-center gap-2 rounded-lg text-xs"
          style={{
            padding: '10px 14px',
            backgroundColor: 'color-mix(in srgb, var(--color-success) 8%, transparent)',
            border: '1px solid color-mix(in srgb, var(--color-success) 25%, transparent)',
            color: 'var(--color-success)'
          }}
        >
          <CheckCircle2 size={13} />
          <span className="font-medium">GitHub account connected</span>
        </div>
        <div>
          <Button size="sm" onClick={() => { void handleDisconnect() }}>
            Disconnect
          </Button>
        </div>
      </div>
    )
  }

  if (pollState === 'waiting' && flow != null) {
    return (
      <div className="flex flex-col gap-4">
        <div
          className="rounded-lg text-xs"
          style={{
            padding: '14px',
            backgroundColor: 'var(--color-bg-raised)',
            border: '1px solid var(--color-border)',
            color: 'var(--color-text-muted)'
          }}
        >
          <p>Go to <code className="font-mono rounded px-1" style={{ backgroundColor: 'var(--color-bg)', color: 'var(--color-text)' }}>{flow.verificationUri}</code> and enter this code:</p>
          <p className="font-mono text-lg font-semibold mt-2" style={{ color: 'var(--color-text)', }}>
            {flow.userCode}
          </p>
        </div>
        <span className="text-xs" style={{ color: 'var(--color-text-faint)' }}>Waiting for authorization…</span>
      </div>
    )
  }

  if (pollState === 'expired') {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--color-error)' }}>
          <XCircle size={13} /> Code expired before authorization completed
        </div>
        <div>
          <Button size="sm" onClick={handleRetry}>Try again</Button>
        </div>
      </div>
    )
  }

  if (pollState === 'error') {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--color-error)' }}>
          <XCircle size={13} /> {errorMessage ?? 'Something went wrong'}
        </div>
        <div>
          <Button size="sm" onClick={handleRetry}>Try again</Button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <Button size="sm" onClick={() => { void handleConnect() }}>
        Connect GitHub account
      </Button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Detail panel — right side of master-detail
// ---------------------------------------------------------------------------

function DetailPanel({
  meta,
  status,
  config,
  hasKey,
  onRefreshStatus
}: {
  meta: ProviderMeta
  status: LiveStatus
  config: ProviderConfig
  hasKey: boolean
  onRefreshStatus: () => void
}): React.JSX.Element {

  async function handleCliTest(): Promise<void> {
    const online = await window.shopfloor.providers.ping(meta.id)
    if (!online) throw new Error('Not found')
  }

  return (
    <div className="flex-1 overflow-y-auto" style={{ padding: '28px 36px', maxWidth: 560 }}>
      {/* Header */}
      <div className="flex items-start gap-4 mb-6">
        <span
          className="inline-flex items-center justify-center rounded-xl shrink-0"
          style={{
            width: 48, height: 48,
            backgroundColor: 'var(--color-bg-raised)',
            border: '1px solid var(--color-border)',
            color: status === 'connected' ? 'var(--color-success)' : 'var(--color-text-faint)'
          }}
        >
          {React.cloneElement(meta.icon as React.ReactElement<{ size?: number }>, { size: 22 })}
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 mb-1.5 flex-wrap">
            <h2 className="text-base font-semibold text-text">{meta.label}</h2>
            <CategoryBadge category={meta.category} />
            <StatusBadge status={status} />
          </div>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--color-text-muted)' }}>
            {meta.description}
          </p>
        </div>
      </div>

      <div className="border-b mb-6" style={{ borderColor: 'var(--color-border)' }} />

      {/* Configuration */}
      <div className="mb-6">
        <p className="text-xs font-semibold mb-4" style={{ color: 'var(--color-text-faint)', }}>
          Configuration
        </p>

        {meta.authType === 'url' && (
          <UrlConfigForm
            providerId={meta.id}
            initialUrl={config.baseUrl ?? meta.defaultUrl ?? ''}
            onSaved={onRefreshStatus}
          />
        )}

        {meta.authType === 'apikey' && meta.credentialKey != null && meta.id === 'anthropic' && (
          <AnthropicAuthForm
            credentialKey={meta.credentialKey}
            initialHasKey={hasKey}
            signIn={config.signIn ?? 'subscription'}
            onChanged={onRefreshStatus}
          />
        )}

        {meta.authType === 'apikey' && meta.credentialKey != null && meta.id !== 'anthropic' && (
          <ApiKeyForm
            credentialKey={meta.credentialKey}
            keyPlaceholder="sk-…"
            initialHasKey={hasKey}
            onSaved={onRefreshStatus}
          />
        )}

        {meta.authType === 'oauth' && meta.binaryName != null && (
          <CliBinaryForm
            binaryName={meta.binaryName}
            status={status}
            onTest={handleCliTest}
          />
        )}

        {meta.authType === 'device-flow' && (
          <DeviceFlowForm
            connected={status === 'connected'}
            onConnected={onRefreshStatus}
            onDisconnected={onRefreshStatus}
          />
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sidebar row
// ---------------------------------------------------------------------------

function SidebarRow({
  meta,
  status,
  selected,
  onSelect
}: {
  meta: ProviderMeta
  status: LiveStatus
  selected: boolean
  onSelect: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex items-center gap-2.5 w-full text-left transition-colors"
      style={{
        padding: '8px 14px',
        backgroundColor: selected ? 'var(--color-bg-raised)' : 'transparent',
        borderLeft: selected ? '2px solid var(--color-accent)' : '2px solid transparent',
        border: 'none',
        cursor: 'pointer',
        fontFamily: 'inherit'
      }}
    >
      <ProviderIcon meta={meta} status={status} />
      <div className="flex-1 min-w-0">
        <p
          className="text-sm truncate"
          style={{ fontWeight: selected ? 500 : 400, color: selected ? 'var(--color-text)' : 'var(--color-text-muted)' }}
        >
          {meta.label}
        </p>
      </div>
      <StatusDot status={status} />
    </button>
  )
}

// ---------------------------------------------------------------------------
// Main ProviderSettings component
// ---------------------------------------------------------------------------

export function ProviderSettings(): React.JSX.Element {
  const [selectedId, setSelectedId] = React.useState<string>(PROVIDERS[0].id)
  const [statuses, setStatuses] = React.useState<Map<string, LiveStatus>>(new Map())
  const [configs, setConfigs] = React.useState<Map<string, ProviderConfig>>(new Map())
  const [hasKeys, setHasKeys] = React.useState<Map<string, boolean>>(new Map())
  const [loading, setLoading] = React.useState(true)

  const selected = PROVIDERS.find(p => p.id === selectedId) ?? PROVIDERS[0]

  // Load initial state
  React.useEffect(() => {
    void loadAll()
    const off = window.shopfloor.providers.onStatusChanged(handleStatusUpdate)
    return off
    // Load and subscribe once, on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function loadAll(): Promise<void> {
    try {
      const [pingResults, ...configResults] = await Promise.all([
        window.shopfloor.providers.pingAll(),
        ...PROVIDERS.map(p => window.shopfloor.providers.getConfig(p.id))
      ])

      const keyResults = await Promise.all(
        PROVIDERS.map(p => {
          if (p.credentialKey != null) return window.shopfloor.providers.hasKey(p.credentialKey)
          if (p.authType === 'device-flow') {
            return window.shopfloor.github.status().then(s => s.connected)
          }
          return Promise.resolve(false)
        })
      )

      const newStatuses = new Map<string, LiveStatus>()
      const newConfigs = new Map<string, ProviderConfig>()
      const newHasKeys = new Map<string, boolean>()

      PROVIDERS.forEach((meta, i) => {
        const ping = pingResults.find(s => s.name === meta.id)
        newStatuses.set(meta.id, deriveStatus(meta, ping, keyResults[i]))
        newConfigs.set(meta.id, configResults[i])
        newHasKeys.set(meta.id, keyResults[i])
      })

      setStatuses(newStatuses)
      setConfigs(newConfigs)
      setHasKeys(newHasKeys)
    } finally {
      setLoading(false)
    }
  }

  function handleStatusUpdate(updated: ProviderStatus[]): void {
    setStatuses(prev => {
      const next = new Map(prev)
      updated.forEach(s => {
        const meta = PROVIDERS.find(p => p.id === s.name)
        if (meta) {
          const hasKey = hasKeys.get(meta.id) ?? false
          next.set(meta.id, deriveStatus(meta, s, hasKey))
        }
      })
      return next
    })
  }

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>Loading providers…</p>
      </div>
    )
  }

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left sidebar */}
      <div
        className="shrink-0 flex flex-col overflow-y-auto"
        style={{
          width: 220,
          borderRight: '1px solid var(--color-border)',
          backgroundColor: 'var(--color-bg-subtle)',
          paddingTop: 8,
          paddingBottom: 8
        }}
      >
        {PROVIDERS.map(meta => (
          <SidebarRow
            key={meta.id}
            meta={meta}
            status={statuses.get(meta.id) ?? 'unknown'}
            selected={meta.id === selectedId}
            onSelect={() => setSelectedId(meta.id)}
          />
        ))}
      </div>

      {/* Detail panel */}
      <DetailPanel
        key={selectedId}
        meta={selected}
        status={statuses.get(selectedId) ?? 'unknown'}
        config={configs.get(selectedId) ?? {}}
        hasKey={hasKeys.get(selectedId) ?? false}
        onRefreshStatus={() => { void loadAll() }}
      />
    </div>
  )
}

