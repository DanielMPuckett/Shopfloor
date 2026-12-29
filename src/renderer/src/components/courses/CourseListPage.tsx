import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { Copy, Pencil, Plus, Upload } from 'lucide-react'
import type { CourseImportResult, CourseSourceKind, LearnerCourseSummary } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { StateLabel } from '@components/ui/StateLabel'
import { errorReason } from '@renderer/lib/error-reason'
import { LessonList } from '@components/tools/lessons/LessonList'
import { VersionUpdateModal } from './VersionUpdateModal'

const SOURCE: Record<CourseSourceKind, string> = { set: 'Shopfloor', imported: 'Imported', own: 'Yours' }

function CourseRow({ course, busy, onOpen, onEdit, onCopy }: { course: LearnerCourseSummary; busy: boolean; onOpen: () => void; onEdit: () => void; onCopy: () => void }): React.JSX.Element {
  const { totalLessons, completedLessons } = course
  const finished = totalLessons > 0 && completedLessons === totalLessons
  return (
    <li aria-label={course.title} className="flex items-center gap-6 py-3">
      <button type="button" onClick={onOpen} className="group min-w-0 flex-1 text-left">
        <span className="text-sm font-semibold text-text group-hover:underline">{course.title}</span>
        {course.description != null && <span className="block truncate text-sm text-text-muted">{course.description}</span>}
      </button>
      <span className="w-20 text-sm text-text-muted">{SOURCE[course.source]}</span>
      <span className="w-32 text-sm text-text-muted">
        {finished ? <StateLabel state="done">Finished</StateLabel> : totalLessons === 0 ? 'No lessons' : `${completedLessons} of ${totalLessons} ${totalLessons === 1 ? 'lesson' : 'lessons'}`}
      </span>
      <span className="flex w-44 gap-1">
        <Button variant="ghost" size="sm" leftIcon={<Copy size={14} />} disabled={busy} onClick={onCopy}>Copy</Button>
        {course.source !== 'set' && (
          <Button variant="ghost" size="sm" leftIcon={<Pencil size={14} />} onClick={onEdit}>Edit</Button>
        )}
      </span>
    </li>
  )
}

/** Every course, with how far the person is in it. */
export function CourseListPage(): React.JSX.Element {
  const navigate = useNavigate()
  const [courses, setCourses] = React.useState<LearnerCourseSummary[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [updated, setUpdated] = React.useState<CourseImportResult | null>(null)

  const load = React.useCallback(async (): Promise<void> => {
    try {
      setCourses(await window.shopfloor.courses.list())
    } catch (err) {
      setError(errorReason(err, 'The courses could not be read.'))
    }
  }, [])
  React.useEffect(() => void load(), [load])

  /** Makes a course one way or another, and opens it in the builder. */
  async function make(call: () => Promise<string>, failed: string): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      void navigate(`/learn/${await call()}/edit`)
    } catch (err) {
      setError(errorReason(err, failed))
      setBusy(false)
    }
  }

  async function importCourse(): Promise<void> {
    setError(null)
    try {
      const filePath = await window.shopfloor.courses.openImportDialog()
      if (filePath == null) return
      const result = await window.shopfloor.courses.import(filePath)
      const { droppedLessonTitles, addedLessonCount } = result.reconciliation
      if (result.isReimport === true && (droppedLessonTitles.length > 0 || addedLessonCount > 0)) {
        setUpdated(result)
        void load()
      } else {
        void navigate(`/learn/${result.courseId}`)
      }
    } catch (err) {
      setError(`The course could not be imported: ${errorReason(err, 'it is not a Shopfloor course file.')}`)
    }
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <header className="flex items-center gap-2 border-b border-border px-6 py-4">
        <h1 className="flex-1 text-base font-bold text-text">Learn</h1>
        <Button variant="outline" size="sm" leftIcon={<Upload size={14} />} onClick={() => void importCourse()}>
          Import course
        </Button>
        <Button
          size="sm"
          leftIcon={<Plus size={14} />}
          disabled={busy}
          onClick={() => void make(() => window.shopfloor.courses.create('Untitled course'), 'The course could not be made.')}
        >
          New course
        </Button>
      </header>
      <div className="flex-1 overflow-y-auto px-6 py-3">
        <h2 className="text-sm font-semibold text-text">Courses</h2>
        {error != null && <p role="alert" className="py-2 text-sm text-error">{error}</p>}
        {courses == null ? (
          error == null && <p className="py-3 text-sm text-text-muted">Loading…</p>
        ) : courses.length === 0 ? (
          <p className="py-3 text-sm text-text-muted">No courses yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {courses.map((course) => (
              <CourseRow
                key={course.id}
                course={course}
                busy={busy}
                onOpen={() => navigate(`/learn/${course.id}`)}
                onEdit={() => navigate(`/learn/${course.id}/edit`)}
                onCopy={() => void make(() => window.shopfloor.courses.copy(course.id), 'The course could not be copied.')}
              />
            ))}
          </ul>
        )}
        <LessonList />
      </div>
      {updated != null && (
        <VersionUpdateModal reconciliation={updated.reconciliation} onContinue={() => navigate(`/learn/${updated.courseId}`)} />
      )}
    </div>
  )
}
