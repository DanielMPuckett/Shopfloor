import React, { useEffect, useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { CourseSandboxMode, CourseTrackDefinition } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// M6-11 — the course settings panel, replacing CourseBuilder.tsx's
// placeholder Settings tab: the sandbox-vs-real-project choice
// (`courses.sandbox_mode`, which M6-10's `gradeStage` actually reads at
// course-start to decide which environment a learner's code tasks execute
// in) and the course-level track list M6-05's unlock-graph canvas can offer
// as options when assigning a lesson's track.
// ---------------------------------------------------------------------------

const DEFAULT_TRACK_COLORS = ['#5aa9e6', '#4fb3a9', '#f2b705', '#e4572e', '#9b8cf2']

export interface CourseSettingsPanelProps {
  courseId: string
  sandboxMode: CourseSandboxMode
  onSandboxModeChange: (mode: CourseSandboxMode) => void
}

export function CourseSettingsPanel({
  courseId,
  sandboxMode,
  onSandboxModeChange
}: CourseSettingsPanelProps): React.JSX.Element {
  const [tracks, setTracks] = useState<CourseTrackDefinition[] | null>(null)

  useEffect(() => {
    void window.shopfloor.courses.getTrackDefinitions(courseId).then(setTracks)
  }, [courseId])

  function persist(next: CourseTrackDefinition[]): void {
    setTracks(next)
    void window.shopfloor.courses.saveTrackDefinitions(courseId, next)
  }

  return (
    <div className="max-w-xl mx-auto p-6 flex flex-col gap-8">
      <section>
        <h3 className="text-sm font-semibold mb-2" style={{ color: 'var(--color-text)' }}>
          Code task environment
        </h3>
        <p className="text-xs mb-3" style={{ color: 'var(--color-text-faint)' }}>
          Determines where a learner's code tasks actually execute once this course starts.
        </p>
        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-2 text-sm" style={{ color: 'var(--color-text)' }}>
            <input
              type="radio"
              name="sandbox-mode"
              checked={sandboxMode === 'sandbox'}
              onChange={() => onSandboxModeChange('sandbox')}
            />
            Sandbox (default) — a disposable, course-owned project. Nothing touches the
            learner's own repos.
          </label>
          <label className="flex items-center gap-2 text-sm" style={{ color: 'var(--color-text)' }}>
            <input
              type="radio"
              name="sandbox-mode"
              checked={sandboxMode === 'real-project'}
              onChange={() => onSandboxModeChange('real-project')}
            />
            Real project — code tasks run against the learner's own registered project.
          </label>
        </div>
      </section>

      <section>
        <h3 className="text-sm font-semibold mb-2" style={{ color: 'var(--color-text)' }}>
          Tracks
        </h3>
        <p className="text-xs mb-3" style={{ color: 'var(--color-text-faint)' }}>
          Named/colored tracks offered when assigning a lesson's track on the unlock graph.
        </p>
        {tracks == null ? (
          <div className="text-xs" style={{ color: 'var(--color-text-faint)' }}>
            Loading…
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {tracks.map((track, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  type="color"
                  value={track.color}
                  onChange={(e) => {
                    const next = tracks.slice()
                    next[i] = { ...track, color: e.target.value }
                    persist(next)
                  }}
                  aria-label={`Color for track ${track.name || i + 1}`}
                />
                <input
                  value={track.name}
                  onChange={(e) => {
                    const next = tracks.slice()
                    next[i] = { ...track, name: e.target.value }
                    persist(next)
                  }}
                  placeholder="Track name"
                  className="flex-1 text-sm px-2 py-1 rounded"
                  style={{ backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
                />
                <button
                  type="button"
                  aria-label="Remove track"
                  onClick={() => persist(tracks.filter((_, idx) => idx !== i))}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                persist([
                  ...tracks,
                  { name: '', color: DEFAULT_TRACK_COLORS[tracks.length % DEFAULT_TRACK_COLORS.length] }
                ])
              }
              className="self-start inline-flex items-center gap-1 text-xs mt-1"
              style={{ color: 'var(--color-accent)' }}
            >
              <Plus size={12} /> Add track
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
