import * as React from 'react'
import { Badge } from '@components/ui/Badge'

export interface ComingSoonPanelProps {
  icon: React.ReactNode
  title: string
  /** Omit for a placeholder that isn't specifically "coming soon" (e.g. Hub, Review) — just blank for now. */
  milestone?: string
  blurb: string
}

/**
 * Centered icon + heading + one line + optional milestone badge placeholder.
 * Reuses EmptyState.tsx's existing visual shape (DESIGN.md's "one shape per
 * concept family") rather than inventing a new placeholder pattern — used for
 * Learn, Code (both "coming soon"), and Hub/Review (placeholder only, no
 * milestone badge since those aren't marked as unavailable, just unbuilt yet).
 */
export function ComingSoonPanel({ icon, title, milestone, blurb }: ComingSoonPanelProps): React.JSX.Element {
  return (
    <div
      data-testid={`coming-soon-${title.toLowerCase()}`}
      className="flex h-full flex-col items-center justify-center gap-3 text-center"
      style={{ color: 'var(--color-text)' }}
    >
      <div style={{ color: 'var(--color-text-faint)' }}>{icon}</div>
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="text-sm max-w-sm" style={{ color: 'var(--color-text-muted)' }}>
        {blurb}
      </p>
      {milestone && (
        <Badge variant="outline" dot>
          {milestone}
        </Badge>
      )}
    </div>
  )
}
