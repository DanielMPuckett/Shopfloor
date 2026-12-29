import * as React from 'react'
import { useSearchParams } from 'react-router-dom'
import { Server, Info, Sparkles } from 'lucide-react'
import { savedMotion, setMotion, type Motion } from '@renderer/lib/motion'
import { AboutSection } from '@components/settings/AboutSection'
import { ProviderSettings } from '@components/settings/ProviderSettings'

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

export function Settings(): React.JSX.Element {
  const [search, setSearch] = useSearchParams()
  const section = NAV.find((n) => n.id === search.get('section'))?.id ?? 'providers'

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
                onClick={() => setSearch({ section: item.id }, { replace: true })}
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
