import { StateLabel } from '@components/ui/StateLabel'
import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { GraduationCap, FolderOpen, Upload, BookOpen } from 'lucide-react'
import type { LearnerCourseSummary, ReconciliationSummary } from '@shared/ipc-types'
import { VersionUpdateModal } from './VersionUpdateModal'

// ---------------------------------------------------------------------------
// M6-14 — the real `/learn` landing page, replacing `Learn.tsx`'s
// `ComingSoonPanel`. Implements `CourseList.stories.tsx`: set courses and
// imported packets in one browsable grid, visually distinguished by a
// source chip + left accent bar (not segregated into tabs, per the story's
// "Key decisions"); progress as "N/M lessons," never XP (grill decision
// #7); a persistent "Import a course file…" action.
//
// The version-update modal (VersionUpdateNotice.stories.tsx) fires HERE,
// right after an import that reconciled against an already-present course
// (`CourseImportResult.isReimport`) — "before returning the learner to the
// player" (M6-14's AC) means before navigating to `/learn/:courseId`, which
// happens only once this modal's "Continue to course" is clicked.
// ---------------------------------------------------------------------------

function SourceChip({ source }: { source: LearnerCourseSummary['source'] }): React.JSX.Element {
  return source === 'set' ? (
    <span
      className="inline-flex items-center gap-1 rounded-full text-2xs px-2 py-0.5"
      style={{ backgroundColor: 'var(--color-accent-subtle)', color: 'var(--color-accent)' }}
    >
      <GraduationCap size={11} /> Shopfloor
    </span>
  ) : (
    <span
      className="inline-flex items-center gap-1 rounded-full text-2xs px-2 py-0.5"
      style={{ backgroundColor: 'var(--color-bg-raised)', color: 'var(--color-text-muted)' }}
    >
      <FolderOpen size={11} /> Imported
    </span>
  )
}

function CourseRow({
  course,
  onOpen
}: {
  course: LearnerCourseSummary
  onOpen: () => void
}): React.JSX.Element {
  const complete = course.totalLessons > 0 && course.completedLessons === course.totalLessons
  return (
    <li className="border-b border-border">
      <button
        onClick={onOpen}
        className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-3 py-3 text-left -outline-offset-2 hover:bg-bg-raised"
      >
        <span className="min-w-56 flex-1">
          <span className="block text-base font-semibold text-text">{course.title}</span>
          {course.description != null && <span className="block text-sm text-text-muted">{course.description}</span>}
        </span>
        <SourceChip source={course.source} />
        <span className="w-32 text-right text-xs text-text-muted">
          {complete ? (
            <StateLabel state="done">Complete</StateLabel>
          ) : (
            `${course.completedLessons} of ${course.totalLessons} lessons`
          )}
        </span>
      </button>
    </li>
  )
}

export function CourseListPage(): React.JSX.Element {
  const navigate = useNavigate()
  const [courses, setCourses] = useState<LearnerCourseSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pendingUpdate, setPendingUpdate] = useState<{ courseId: string; reconciliation: ReconciliationSummary } | null>(
    null
  )

  const reload = useCallback(() => {
    setLoading(true)
    void window.shopfloor.courses
      .list()
      .then((list) => setCourses(list))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  async function handleImport(): Promise<void> {
    setError(null)
    const filePath = await window.shopfloor.courses.openImportDialog()
    if (filePath == null) return
    try {
      const result = await window.shopfloor.courses.import(filePath)
      reload()
      const changed = result.reconciliation.droppedLessonTitles.length > 0 || result.reconciliation.addedLessonCount > 0
      if (result.isReimport === true && changed) {
        setPendingUpdate({ courseId: result.courseId, reconciliation: result.reconciliation })
      } else {
        navigate(`/learn/${result.courseId}`)
      }
    } catch {
      setError("Couldn't import that file — it doesn't look like a Shopfloor course packet.")
    }
  }

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <div
        className="flex items-center justify-between px-6 py-4 border-b shrink-0"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <div className="flex items-center gap-2">
          <GraduationCap size={20} color="var(--color-accent)" />
          <h1 className="text-base font-bold" style={{ color: 'var(--color-text)' }}>
            Learn
          </h1>
        </div>
        <button
          onClick={() => void handleImport()}
          className="inline-flex items-center gap-1.5 text-xs rounded-md px-3 py-1.5"
          style={{ backgroundColor: 'var(--color-accent)', color: 'var(--color-on-accent)' }}
        >
          <Upload size={13} /> Import a course file…
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {error != null && (
          <div
            role="alert"
            className="rounded-md px-3 py-2 text-sm mb-4"
            style={{ backgroundColor: 'color-mix(in srgb, var(--color-error) 10%, transparent)', color: 'var(--color-error)' }}
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-36 rounded-lg animate-pulse" style={{ backgroundColor: 'var(--color-bg-raised)' }} />
            ))}
          </div>
        ) : courses.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center py-20">
            <BookOpen size={40} color="var(--color-text-faint)" />
            <div className="mt-3 text-sm font-medium" style={{ color: 'var(--color-text)' }}>
              No courses yet
            </div>
            <div className="text-xs mt-1 max-w-sm" style={{ color: 'var(--color-text-muted)' }}>
              Shopfloor's starter courses will appear here, or import a learning packet a
              teacher shared with you.
            </div>
          </div>
        ) : (
          <ul role="list" className="border-t border-border">
            {courses.map((c) => (
              <CourseRow key={c.id} course={c} onOpen={() => navigate(`/learn/${c.id}`)} />
            ))}
          </ul>
        )}
      </div>

      {pendingUpdate != null && (
        <VersionUpdateModal
          reconciliation={pendingUpdate.reconciliation}
          onContinue={() => {
            const courseId = pendingUpdate.courseId
            setPendingUpdate(null)
            navigate(`/learn/${courseId}`)
          }}
        />
      )}
    </div>
  )
}
