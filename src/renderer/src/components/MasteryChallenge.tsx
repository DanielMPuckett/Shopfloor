import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import type { MasteryChallenge as MasteryChallengeType } from '@shared/ipc-types'
import { useChallengeGuardStore } from '@stores/challengeGuardStore'

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

type ChallengeTypeKey = 'implement' | 'refactor' | 'extend'

const TYPE_COLORS: Record<ChallengeTypeKey, string> = {
  implement: 'var(--color-running)',
  refactor: 'var(--color-warning)',
  extend: 'var(--color-success)',
}

function TypeBadge({ type }: { type: ChallengeTypeKey }): React.JSX.Element {
  const color = TYPE_COLORS[type] ?? 'var(--color-text-faint)'
  return (
    <span
      style={{
        fontSize: 'var(--text-2xs)',
        fontWeight: 700,
        padding: '2px 8px',
        borderRadius: 999,
        background: `color-mix(in srgb, ${color} 12%, transparent)`,
        color,
      }}
    >
      {type.charAt(0).toUpperCase() + type.slice(1).toLowerCase()}
    </span>
  )
}

function XPBadge({ xp }: { xp: number }): React.JSX.Element {
  return (
    <span
      style={{
        fontSize: 'var(--text-2xs)',
        fontWeight: 700,
        padding: '3px 10px',
        borderRadius: 999,
        background: 'color-mix(in srgb, var(--color-running) 15%, transparent)',
        color: 'var(--color-running)',
      }}
    >
      +{xp} XP
    </span>
  )
}

function XPGainAnimation(): React.JSX.Element {
  return (
    <div
      style={{
        position: 'absolute',
        top: '40%',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 200,
        pointerEvents: 'none',
      }}
    >
      <style>{`@keyframes xp-float { 0%{opacity:1;transform:translateY(0) translateX(-50%)} 100%{opacity:0;transform:translateY(-60px) translateX(-50%)} }`}</style>
      <div
        style={{
          fontSize: 'var(--text-xl)',
          fontWeight: 800,
          color: 'var(--color-running)',
          animation: 'xp-float 1.5s ease-out forwards',
          whiteSpace: 'nowrap',
        }}
      >
        +{100} XP
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export interface MasteryChallengeProps {
  challengeId: string
  onComplete: (xpEarned: number) => void
  onDismiss: () => void
}

type TestState = 'idle' | 'running' | 'passed' | 'failed'

export function MasteryChallenge({
  challengeId,
  onComplete,
  onDismiss,
}: MasteryChallengeProps): React.JSX.Element {
  const navigate = useNavigate()
  const [challenge, setChallenge] = React.useState<MasteryChallengeType | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [userCode, setUserCode] = React.useState('')
  const [testState, setTestState] = React.useState<TestState>('idle')
  const [testFeedback, setTestFeedback] = React.useState('')
  const [showXP, setShowXP] = React.useState(false)
  const [isDone, setIsDone] = React.useState(false)

  React.useEffect(() => {
    // challengeId is the runId for lookup
    window.shopfloor.mastery.getChallenge(challengeId).then((c) => {
      setChallenge(c)
      if (c) setUserCode(c.skeletonCode)
      setLoading(false)
    }).catch(() => setLoading(false))
  }, [challengeId])

  // Block navigation (in-app and window close) until the challenge is completed or dismissed.
  // The app uses a declarative <HashRouter>, not a data router, so react-router's useBlocker
  // is unavailable here — a shared guard store intercepts navigation triggers instead.
  const setGuardActive = useChallengeGuardStore((s) => s.setActive)

  React.useEffect(() => {
    setGuardActive(!isDone)
    return () => setGuardActive(false)
  }, [isDone, setGuardActive])

  React.useEffect(() => {
    if (isDone) return
    const handleBeforeUnload = (e: BeforeUnloadEvent): void => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [isDone])

  const handleRunTests = React.useCallback(async () => {
    if (!challenge) return
    if (!challenge.acceptanceTest) {
      setTestState('passed')
      setTestFeedback('No automated test — submission accepted.')
      return
    }
    setTestState('running')
    try {
      const result = await window.shopfloor.mastery.submitSolution(challenge.id, userCode)
      setTestState(result.passed ? 'passed' : 'failed')
      setTestFeedback(result.feedback)
    } catch {
      setTestState('failed')
      setTestFeedback('Error running tests.')
    }
  }, [challenge, userCode])

  const handleComplete = React.useCallback(() => {
    if (!challenge || testState !== 'passed') return
    setShowXP(true)
    setTimeout(() => {
      setIsDone(true)
      onComplete(challenge.xpReward)
      navigate(-1)
    }, 1500)
  }, [challenge, testState, onComplete, navigate])

  const handleDismiss = React.useCallback(async () => {
    if (!challenge) return
    setIsDone(true)
    await window.shopfloor.mastery.dismiss(challenge.id)
    onDismiss()
    navigate(-1)
  }, [challenge, onDismiss, navigate])

  if (loading) {
    return (
      <div
        className="absolute inset-0 flex items-center justify-center"
        style={{ background: 'var(--color-bg)' }}
      >
        <span className="text-text-faint text-sm">Loading challenge...</span>
      </div>
    )
  }

  if (!challenge) {
    return (
      <div
        className="absolute inset-0 flex flex-col items-center justify-center gap-4"
        style={{ background: 'var(--color-bg)' }}
      >
        <span className="text-text-muted text-sm">Challenge not found.</span>
        <button
          onClick={() => navigate(-1)}
          className="text-xs text-accent hover:underline"
        >
          Go back
        </button>
      </div>
    )
  }

  const canComplete = testState === 'passed'

  return (
    <div
      className="absolute inset-0 flex flex-col"
      style={{ background: 'var(--color-bg)', zIndex: 100 }}
    >
      {showXP && <XPGainAnimation />}

      {/* Top bar */}
      <div
        className="flex items-center justify-between px-5 py-3 border-b shrink-0"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <div className="flex items-center gap-3">
          <TypeBadge type={challenge.challengeType} />
          <span className="text-sm font-bold text-text">{challenge.title}</span>
        </div>
        <div className="flex items-center gap-3">
          <XPBadge xp={challenge.xpReward} />
          <button
            onClick={handleDismiss}
            className="text-xs text-text-faint hover:text-text transition-colors"
          >
            Dismiss
          </button>
        </div>
      </div>

      {/* Two-column layout */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left: context snippet */}
        <div
          className="flex flex-col gap-2 p-5 overflow-y-auto"
          style={{
            flex: 1,
            borderRight: '1px solid var(--color-border)',
          }}
        >
          <div
            className="text-2xs font-bold"
            style={{ color: 'var(--color-text-faint)' }}
          >
            Context
          </div>
          <pre
            className="flex-1 rounded-lg p-3 text-xs leading-relaxed overflow-auto"
            style={{
              background: 'var(--color-floor)',
              color: 'var(--color-text)',
              fontFamily: 'var(--font-mono)',
              border: '1px solid var(--color-border)',
            }}
          >
            {challenge.contextSnippet}
          </pre>
        </div>

        {/* Right: editor + results */}
        <div className="flex flex-col gap-2 p-5 overflow-y-auto" style={{ flex: 1 }}>
          <div
            className="text-2xs font-bold"
            style={{ color: 'var(--color-text-faint)' }}
          >
            Your implementation
          </div>
          <textarea
            value={userCode}
            onChange={(e) => {
              setUserCode(e.target.value)
              if (testState !== 'idle') setTestState('idle')
            }}
            spellCheck={false}
            className="flex-1 rounded-lg p-3 text-xs leading-relaxed resize-none focus:outline-none focus:ring-1 focus:ring-running"
            style={{
              background: 'color-mix(in srgb, var(--color-running) 6%, transparent)',
              color: 'var(--color-text)',
              fontFamily: 'var(--font-mono)',
              border: '1px solid var(--color-border)',
              minHeight: '180px',
            }}
          />

          {/* Test result panel */}
          {testState === 'idle' && (
            <div
              className="rounded-lg p-3 text-xs"
              style={{
                background: 'var(--color-bg)',
                border: '1px solid var(--color-border)',
                color: 'var(--color-text-faint)',
              }}
            >
              {challenge.acceptanceTest ? 'Run tests to see results.' : 'No automated test — submit when confident.'}
            </div>
          )}
          {testState === 'running' && (
            <div
              className="rounded-lg p-3 text-xs animate-pulse"
              style={{
                background: 'var(--color-bg)',
                border: '1px solid var(--color-border)',
                color: 'var(--color-text-faint)',
              }}
            >
              Running tests...
            </div>
          )}
          {testState === 'passed' && (
            <div
              className="rounded-lg p-3"
              style={{
                background: 'color-mix(in srgb, var(--color-success) 10%, transparent)',
                border: '1px solid color-mix(in srgb, var(--color-success) 30%, transparent)',
              }}
            >
              <div className="text-xs font-bold" style={{ color: 'var(--color-success)', marginBottom: 2 }}>
                All tests passed
              </div>
              <div className="text-2xs" style={{ color: 'var(--color-text-muted)' }}>
                {testFeedback || 'Implementation looks correct.'}
              </div>
            </div>
          )}
          {testState === 'failed' && (
            <div
              className="rounded-lg p-3"
              style={{
                background: 'color-mix(in srgb, var(--color-error) 8%, transparent)',
                border: '1px solid color-mix(in srgb, var(--color-error) 20%, transparent)',
              }}
            >
              <div className="text-xs font-bold" style={{ color: 'var(--color-error)', marginBottom: 6 }}>
                Tests failed
              </div>
              <pre
                className="text-2xs whitespace-pre-wrap"
                style={{ color: 'var(--color-text-muted)', fontFamily: 'var(--font-mono)' }}
              >
                {testFeedback}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* Bottom action bar */}
      <div
        className="flex items-center justify-between px-5 py-3 border-t shrink-0"
        style={{
          borderColor: 'var(--color-border)',
          background: 'var(--color-bg-raised)',
        }}
      >
        <button
          onClick={handleDismiss}
          className="text-xs text-text-faint hover:text-text transition-colors px-4 py-2 rounded-md"
        >
          Dismiss
        </button>
        <div className="flex items-center gap-2">
          <button
            onClick={handleRunTests}
            disabled={testState === 'running'}
            className="text-xs font-semibold px-4 py-2 rounded-md border transition-colors disabled:opacity-50"
            style={{
              background: 'var(--color-bg-raised)',
              color: 'var(--color-text)',
              borderColor: 'var(--color-border)',
            }}
          >
            Run Tests
          </button>
          <button
            onClick={handleComplete}
            disabled={!canComplete}
            className="text-xs font-bold px-4 py-2 rounded-md transition-all disabled:cursor-not-allowed"
            style={{
              background: canComplete ? 'var(--color-accent)' : 'var(--color-bg-raised)',
              color: canComplete ? 'var(--color-on-accent)' : 'var(--color-text-faint)',
              border: 'none',
            }}
          >
            Complete +{challenge.xpReward} XP
          </button>
        </div>
      </div>
    </div>
  )
}
