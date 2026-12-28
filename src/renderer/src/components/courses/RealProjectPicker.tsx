import React, { useEffect, useState } from 'react'
import { FolderOpen } from 'lucide-react'
import { Button } from '@components/ui/Button'
import type { Project } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// M6-14 — closes the real-project↔course link gap M6-10 explicitly flagged:
// a one-time "choose your project" picker, shown only the first time a
// `sandbox_mode = 'real-project'` course is opened and no project is linked
// yet. Reuses `projects:list` — the SAME registered-project list
// `EmptyState.tsx`'s own picker already reads — rather than building a new
// project-selection surface, per the handoff's explicit instruction.
// ---------------------------------------------------------------------------

export interface RealProjectPickerProps {
  onChoose: (projectId: string) => void
  /** The picker covers the top bar, so it needs its own way out. */
  onBack: () => void
}

export function RealProjectPicker({ onChoose, onBack }: RealProjectPickerProps): React.JSX.Element {
  const [projects, setProjects] = useState<Project[]>([])

  useEffect(() => {
    void window.shopfloor.projects.list().then(setProjects)
  }, [])

  return (
    <div
      className="fixed inset-0 flex items-center justify-center z-50"
      style={{ backgroundColor: 'var(--color-scrim)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Choose a project"
    >
      <div
        className="rounded-lg w-full max-w-sm p-5"
        style={{ backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
      >
        <div className="text-sm font-semibold mb-1.5" style={{ color: 'var(--color-text)' }}>
          This course applies techniques to your own project
        </div>
        <div className="text-sm leading-relaxed mb-3" style={{ color: 'var(--color-text-muted)' }}>
          Choose which registered project its code tasks should run against.
        </div>
        {projects.length === 0 ? (
          <div className="text-xs" style={{ color: 'var(--color-text-faint)' }}>
            No projects are registered yet — register one from the Hub first.
          </div>
        ) : (
          <ul className="space-y-1">
            {projects.map((p) => (
              <li key={p.id}>
                <button
                  onClick={() => onChoose(p.id)}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--color-bg-subtle)', color: 'var(--color-text)' }}
                >
                  <FolderOpen size={14} />
                  {p.name}
                </button>
              </li>
            ))}
          </ul>
        )}
        <Button variant="secondary" size="sm" className="mt-4" onClick={onBack}>All courses</Button>
      </div>
    </div>
  )
}
