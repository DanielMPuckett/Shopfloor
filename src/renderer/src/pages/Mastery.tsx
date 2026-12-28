import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import type { MasteryChallenge } from '@shared/ipc-types'

type ChallengeTypeKey = 'implement' | 'refactor' | 'extend'

const TYPE_COLORS: Record<ChallengeTypeKey, string> = {
  implement: 'var(--color-running)',
  refactor: 'var(--color-warning)',
  extend: 'var(--color-success)',
}

function TypeBadge({ type }: { type: string }): React.JSX.Element {
  const color = TYPE_COLORS[type as ChallengeTypeKey] ?? 'var(--color-text-faint)'
  return (
    <span
      style={{
        fontSize: 'var(--text-2xs)',
        fontWeight: 700,
        padding: '2px 7px',
        borderRadius: 999,
        background: `color-mix(in srgb, ${color} 12%, transparent)`,
        color,
      }}
    >
      {type.charAt(0).toUpperCase() + type.slice(1).toLowerCase()}
    </span>
  )
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export function Mastery(): React.JSX.Element {
  const navigate = useNavigate()
  const [challenges, setChallenges] = React.useState<MasteryChallenge[]>([])
  const [xp, setXp] = React.useState(0)
  const [loading, setLoading] = React.useState(true)

  React.useEffect(() => {
    Promise.all([
      window.shopfloor.mastery.list(),
      window.shopfloor.mastery.getXp(),
    ]).then(([cs, totalXp]) => {
      setChallenges(cs)
      setXp(totalXp)
      setLoading(false)
    }).catch(() => setLoading(false))
  }, [])

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <span className="text-text-faint text-sm">Loading mastery history...</span>
      </div>
    )
  }

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      {/* Header */}
      <div
        className="flex items-center justify-between px-6 py-4 border-b shrink-0"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <div>
          <h1 className="text-base font-bold text-text">Mastery</h1>
          <p className="text-xs text-text-muted mt-0.5">
            Coding challenges generated from your production runs
          </p>
        </div>
        <div
          className="text-sm font-bold"
          style={{ color: 'var(--color-accent)' }}
        >
          {xp.toLocaleString()} XP total
        </div>
      </div>

      {/* Challenge list */}
      <div className="flex-1 overflow-y-auto px-6 py-4">
        {challenges.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 gap-2">
            <span className="text-text-faint text-sm">No mastery challenges yet.</span>
            <span className="text-text-faint text-xs">
              Run a pipeline — the Critic Agent will generate your first challenge.
            </span>
          </div>
        ) : (
          <ul className="space-y-2">
            {challenges.map((c) => (
              <li
                key={c.id}
                className="rounded-lg border p-4 flex items-start justify-between gap-4"
                style={{
                  background: 'var(--color-bg-raised)',
                  borderColor: 'var(--color-border)',
                }}
              >
                <div className="flex flex-col gap-1.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <TypeBadge type={c.challengeType} />
                    <span className="text-sm font-semibold text-text truncate">{c.title}</span>
                  </div>
                  <span className="text-xs text-text-faint">
                    {formatDate(c.createdAt)}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {c.dismissedAt != null && !c.completed ? (
                    <>
                      <span
                        className="text-2xs font-semibold px-2 py-0.5 rounded-full"
                        style={{
                          background: 'var(--color-bg)',
                          color: 'var(--color-text-faint)',
                          border: '1px solid var(--color-border)',
                        }}
                      >
                        Dismissed
                      </span>
                      <button
                        onClick={() => navigate(`/mastery/challenge/${c.runId}`)}
                        className="text-xs font-semibold px-3 py-1 rounded-md transition-colors"
                        style={{
                          background: 'var(--color-accent)',
                          color: 'var(--color-on-accent)',
                          border: 'none',
                        }}
                      >
                        Complete now
                      </button>
                    </>
                  ) : c.completed ? (
                    <span
                      className="text-2xs font-semibold px-2 py-0.5 rounded-full"
                      style={{
                        background: 'color-mix(in srgb, var(--color-success) 12%, transparent)',
                        color: 'var(--color-success)',
                        border: '1px solid color-mix(in srgb, var(--color-success) 30%, transparent)',
                      }}
                    >
                      +{c.xpReward} XP
                    </span>
                  ) : (
                    <button
                      onClick={() => navigate(`/mastery/challenge/${c.runId}`)}
                      className="text-xs font-semibold px-3 py-1 rounded-md transition-colors"
                      style={{
                        background: 'var(--color-accent)',
                        color: 'var(--color-on-accent)',
                        border: 'none',
                      }}
                    >
                      Start challenge
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
