import React from 'react'
import { RefreshCw, AlertTriangle, Sparkles } from 'lucide-react'
import type { ReconciliationSummary } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// M6-14 — wires M6-04's reconciliation summary into the blocking modal from
// VersionUpdateNotice.stories.tsx. Per grill decisions #26/#36, this never
// shows a version number/hash/timestamp; per decision #38 it names BOTH
// directions of change (dropped lessons by title, added lessons by count),
// not just drops (the story file predates #38 and only showed drops — see
// the handoff's explicit instruction to add the "added" half).
// ---------------------------------------------------------------------------

export interface VersionUpdateModalProps {
  reconciliation: ReconciliationSummary
  onContinue: () => void
}

export function VersionUpdateModal({ reconciliation, onContinue }: VersionUpdateModalProps): React.JSX.Element {
  const { droppedLessonTitles, addedLessonCount } = reconciliation

  return (
    <div
      className="fixed inset-0 flex items-center justify-center z-50"
      style={{ backgroundColor: 'var(--color-scrim)' }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="rounded-lg w-full max-w-sm"
        style={{ backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
      >
        <div className="flex items-start gap-3 p-5">
          <RefreshCw size={18} color="var(--color-accent)" style={{ flexShrink: 0, marginTop: 1 }} />
          <div>
            <div className="text-sm font-semibold mb-1.5" style={{ color: 'var(--color-text)' }}>
              This course was updated
            </div>
            <div className="text-sm leading-relaxed" style={{ color: 'var(--color-text-muted)' }}>
              The course author made changes since you last opened it. Your progress on lessons
              that are still part of the course has been kept.
            </div>

            {addedLessonCount > 0 && (
              <div
                className="rounded-md p-2.5 mt-3 text-xs flex items-center gap-1.5"
                style={{ backgroundColor: 'var(--color-accent-subtle)', color: 'var(--color-text)' }}
              >
                <Sparkles size={12} color="var(--color-accent)" />
                {addedLessonCount} new lesson{addedLessonCount > 1 ? 's' : ''} added
              </div>
            )}

            {droppedLessonTitles.length > 0 && (
              <div
                className="rounded-md p-2.5 mt-3 text-xs"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--color-warning) 10%, transparent)',
                  color: 'var(--color-text)'
                }}
              >
                <div className="flex items-center gap-1.5 font-medium mb-1" style={{ color: 'var(--color-warning)' }}>
                  <AlertTriangle size={12} /> No longer part of this course
                </div>
                <ul className="list-disc pl-4 space-y-0.5" style={{ color: 'var(--color-text-muted)' }}>
                  {droppedLessonTitles.map((title) => (
                    <li key={title}>{title}</li>
                  ))}
                </ul>
                <div className="mt-1.5" style={{ color: 'var(--color-text-faint)' }}>
                  Your completed-lesson progress for these was removed along with them.
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="flex justify-end px-5 pb-5">
          <button
            onClick={onContinue}
            className="text-sm rounded-md px-4 py-2"
            style={{ backgroundColor: 'var(--color-accent)', color: 'var(--color-on-accent)' }}
          >
            Continue to course
          </button>
        </div>
      </div>
    </div>
  )
}
