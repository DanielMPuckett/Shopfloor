import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { Server, Sparkles, Info, X } from 'lucide-react'
import { ProviderSettings } from '@components/settings/ProviderSettings'
import { Button } from '@components/ui/Button'
import type { UpdateCheckResult } from '@shared/ipc-types'

type SettingsSection = 'providers' | 'appearance' | 'about'

interface NavItem {
  id: SettingsSection
  label: string
  icon: React.ReactNode
}

const NAV: NavItem[] = [
  { id: 'providers',   label: 'Providers',   icon: <Server size={14} /> },
  { id: 'appearance',  label: 'Appearance',  icon: <Sparkles size={14} /> },
  { id: 'about',       label: 'About',       icon: <Info size={14} /> }
]

function PlaceholderSection({ title, description }: { title: string; description: string }): React.JSX.Element {
  return (
    <div className="flex-1 flex flex-col">
      <div className="p-6 border-b" style={{ borderColor: 'var(--color-border)' }}>
        <h2 className="text-sm font-semibold text-text">{title}</h2>
        <p className="text-xs mt-1" style={{ color: 'var(--color-text-muted)' }}>{description}</p>
      </div>
      <div className="flex-1 flex items-center justify-center">
        <p className="text-sm" style={{ color: 'var(--color-text-faint)' }}>Coming in a future sprint.</p>
      </div>
    </div>
  )
}

type UpdateState = 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'ready' | 'error'

function AboutSection(): React.JSX.Element {
  const [version, setVersion] = React.useState<string | null>(null)
  const [updateState, setUpdateState] = React.useState<UpdateState>('idle')
  const [updateResult, setUpdateResult] = React.useState<UpdateCheckResult | null>(null)
  const [updateError, setUpdateError] = React.useState<string | null>(null)

  React.useEffect(() => {
    void window.shopfloor.app.getVersion().then(setVersion)
  }, [])

  React.useEffect(() => {
    return window.shopfloor.updater.onDownloaded(() => setUpdateState('ready'))
  }, [])

  async function handleCheckForUpdates(): Promise<void> {
    setUpdateState('checking')
    setUpdateError(null)
    try {
      const result = await window.shopfloor.updater.check()
      setUpdateResult(result)
      setUpdateState(result.available ? 'available' : 'up-to-date')
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'Failed to check for updates')
      setUpdateState('error')
    }
  }

  async function handleDownload(): Promise<void> {
    setUpdateState('downloading')
    setUpdateError(null)
    try {
      await window.shopfloor.updater.download()
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'Failed to download update')
      setUpdateState('error')
    }
  }

  return (
    <div className="flex-1 flex flex-col">
      <div className="p-6 border-b" style={{ borderColor: 'var(--color-border)' }}>
        <h2 className="text-sm font-semibold text-text">About</h2>
        <p className="text-xs mt-1" style={{ color: 'var(--color-text-muted)' }}>
          Version info, licenses, and release notes.
        </p>
      </div>
      <div className="flex-1 flex flex-col items-center justify-center gap-3">
        <p className="text-sm" style={{ color: 'var(--color-text-faint)' }}>
          Shopfloor {version ?? '…'}
        </p>

        {updateState === 'idle' && (
          <Button variant="secondary" size="sm" onClick={(): void => void handleCheckForUpdates()}>
            Check for Updates
          </Button>
        )}

        {updateState === 'checking' && (
          <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Checking for updates…</p>
        )}

        {updateState === 'up-to-date' && (
          <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>You&apos;re up to date.</p>
        )}

        {updateState === 'available' && updateResult != null && (
          <div className="flex flex-col items-center gap-2">
            <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
              Version {updateResult.latestVersion} is available.
            </p>
            <Button variant="secondary" size="sm" onClick={(): void => void handleDownload()}>
              Download &amp; Install
            </Button>
          </div>
        )}

        {updateState === 'downloading' && (
          <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Downloading update…</p>
        )}

        {updateState === 'ready' && (
          <div className="flex flex-col items-center gap-2">
            <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Update downloaded.</p>
            <Button variant="secondary" size="sm" onClick={(): void => void window.shopfloor.updater.install()}>
              Restart to Update
            </Button>
          </div>
        )}

        {updateState === 'error' && updateError != null && (
          <p role="alert" className="text-xs" style={{ color: 'var(--color-error)' }}>
            {updateError}
          </p>
        )}
      </div>
    </div>
  )
}

export function Settings(): React.JSX.Element {
  const navigate = useNavigate()
  const [section, setSection] = React.useState<SettingsSection>('providers')

  return (
    <div className="flex flex-col h-full">
      {/* Top bar */}
      <div
        className="flex items-center justify-between shrink-0 border-b"
        style={{ padding: '0 20px', height: 48, borderColor: 'var(--color-border)' }}
      >
        <h1 className="text-sm font-semibold text-text">Settings</h1>
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="inline-flex items-center justify-center rounded-md transition-colors hover:bg-bg-subtle"
          style={{ width: 30, height: 30, color: 'var(--color-text-muted)' }}
          aria-label="Close settings"
        >
          <X size={15} />
        </button>
      </div>

      {/* Body: left nav + content */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left nav */}
        <div
          className="shrink-0 flex flex-col pt-3 pb-3"
          style={{
            width: 180,
            borderRight: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-bg-subtle)'
          }}
        >
          <p
            className="text-xs font-semibold uppercase tracking-widest px-5 pb-2"
            style={{ color: 'var(--color-text-faint)', letterSpacing: '0.07em' }}
          >
            General
          </p>
          {NAV.map(item => {
            const active = item.id === section
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className="flex items-center gap-2.5 w-full text-left transition-colors"
                style={{
                  padding: '8px 16px 8px 20px',
                  color: active ? 'var(--color-text)' : 'var(--color-text-muted)',
                  fontWeight: active ? 500 : 400,
                  fontSize: 13,
                  backgroundColor: active ? 'var(--color-bg)' : 'transparent',
                  borderLeft: active ? '2px solid var(--color-accent)' : '2px solid transparent',
                  border: 'none',
                  cursor: 'pointer',
                  fontFamily: 'inherit'
                }}
              >
                <span style={{ color: active ? 'var(--color-accent)' : 'inherit' }}>{item.icon}</span>
                {item.label}
              </button>
            )
          })}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-hidden flex flex-col">
          {section === 'providers' && (
            <>
              <div className="p-5 border-b shrink-0" style={{ borderColor: 'var(--color-border)' }}>
                <h2 className="text-sm font-semibold text-text">Providers</h2>
                <p className="text-xs mt-1" style={{ color: 'var(--color-text-muted)' }}>
                  Configure AI providers and credentials. All keys are stored in the OS keychain.
                </p>
              </div>
              <ProviderSettings />
            </>
          )}
          {section === 'appearance' && (
            <PlaceholderSection title="Appearance" description="Theme, font size, and display preferences." />
          )}
          {section === 'about' && <AboutSection />}
        </div>
      </div>
    </div>
  )
}
