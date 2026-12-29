import * as React from 'react'
import { Server, Info, Sparkles } from 'lucide-react'
import { savedMotion, setMotion, type Motion } from '@renderer/lib/motion'
import { LicensesDialog } from '@components/settings/LicensesDialog'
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

const MOTION_OPTIONS: Array<{ value: Motion; label: string }> = [
  { value: 'system', label: 'Follow the system setting' },
  { value: 'reduced', label: 'Reduce motion' }
]

function AppearanceSection(): React.JSX.Element {
  const [motion, choose] = React.useState(savedMotion)
  return (
    <div className="flex-1 overflow-y-auto p-5">
      <h2 className="mb-4 text-sm font-semibold text-text">Appearance</h2>
      <fieldset className="flex flex-col gap-2 text-sm">
        <legend className="mb-2 text-xs font-medium text-text-muted">Motion</legend>
        {MOTION_OPTIONS.map((option) => (
          <label key={option.value} className="flex items-center gap-2">
            <input
              type="radio"
              name="motion"
              checked={motion === option.value}
              onChange={() => {
                setMotion(option.value)
                choose(option.value)
              }}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
    </div>
  )
}

type UpdateState = 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'ready' | 'error'

function AboutSection(): React.JSX.Element {
  const [version, setVersion] = React.useState<string | null>(null)
  const [updateState, setUpdateState] = React.useState<UpdateState>('idle')
  const [updateResult, setUpdateResult] = React.useState<UpdateCheckResult | null>(null)
  const [updateError, setUpdateError] = React.useState<string | null>(null)
  const [showLicenses, setShowLicenses] = React.useState(false)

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
          The version, updates and licenses.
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

        <Button variant="ghost" size="sm" onClick={() => setShowLicenses(true)}>
          Licenses
        </Button>
        {showLicenses && <LicensesDialog onClose={() => setShowLicenses(false)} />}
      </div>
    </div>
  )
}

export function Settings(): React.JSX.Element {
  const [section, setSection] = React.useState<SettingsSection>('providers')

  return (
    <div className="flex flex-col h-full">
      {/* Top bar */}
      <div
        className="flex items-center justify-between shrink-0 border-b"
        style={{ padding: '0 20px', height: 48, borderColor: 'var(--color-border)' }}
      >
        <h1 className="text-sm font-semibold text-text">Settings</h1>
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
            className="text-xs font-semibold px-5 pb-2"
            style={{ color: 'var(--color-text-faint)', }}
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
                  fontSize: 'var(--text-sm)',
                  backgroundColor: active ? 'var(--color-bg)' : 'transparent',
                  border: 'none',
                  borderLeft: `2px solid ${active ? 'var(--color-accent)' : 'transparent'}`,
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
          {section === 'appearance' && <AppearanceSection />}
          {section === 'about' && <AboutSection />}
        </div>
      </div>
    </div>
  )
}
