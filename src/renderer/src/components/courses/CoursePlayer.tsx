import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, Circle, Lock, GraduationCap, ChevronLeft, ChevronRight, PartyPopper } from 'lucide-react'
import type { CourseSummary, LessonBlock, PlayerSidebar, SidebarLessonEntry } from '@shared/ipc-types'
import { LessonCodeTaskPanel } from './LessonCodeTaskPanel'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { LessonQuiz } from './LessonQuiz'
import { RealProjectPicker } from './RealProjectPicker'

// ---------------------------------------------------------------------------
// M6-14 — the real course player, replacing CoursePlayer.stories.tsx's
// mocked shell. The sidebar renders `course-player-service.ts`'s already-
// flattened `PlayerSidebar` directly (no flattening logic here — per the
// handoff, that belongs in the tested main-process module, not ad hoc in
// this component). A track-choice point (grill decision #21) is a blocking,
// explicit modal, never silent auto-assignment. The one-time real-project
// picker (M6-14's own gap-close) blocks the body until resolved for a
// 'real-project' course with no project linked yet.
// ---------------------------------------------------------------------------

const STATUS_ICON: Record<SidebarLessonEntry['status'], React.ReactNode> = {
  done: <CheckCircle2 size={14} color="var(--color-success)" />,
  current: <Circle size={14} color="var(--color-accent)" fill="var(--color-accent)" />,
  available: <Circle size={14} color="var(--color-text-faint)" />,
  locked: <Lock size={12} color="var(--color-text-faint)" />
}

const STATUS_NAME: Record<SidebarLessonEntry['status'], string> = {
  done: 'Done',
  current: 'Current',
  available: 'Available',
  locked: 'Locked'
}

function Sidebar({
  lessons,
  selectedId,
  onSelect
}: {
  lessons: SidebarLessonEntry[]
  selectedId: string | null
  onSelect: (id: string) => void
}): React.JSX.Element {
  return (
    <div
      className="w-64 shrink-0 p-3 overflow-y-auto"
      style={{ borderRight: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg-subtle)' }}
    >
      {lessons.map((l) => {
        const locked = l.status === 'locked'
        return (
          <button
            type="button"
            key={l.id}
            disabled={locked}
            aria-current={l.id === selectedId ? 'true' : undefined}
            onClick={() => onSelect(l.id)}
            className="flex w-full items-center text-left gap-2 px-2 py-2 rounded-md text-sm"
            style={{
              backgroundColor: l.id === selectedId ? 'var(--color-accent-subtle)' : 'transparent',
              color: locked ? 'var(--color-text-faint)' : 'var(--color-text)',
              cursor: locked ? 'default' : 'pointer'
            }}
          >
            <span role="img" aria-label={STATUS_NAME[l.status]} className="flex w-4 shrink-0 justify-center">
              {STATUS_ICON[l.status]}
            </span>
            <span className="truncate">{l.title}</span>
            {l.trackName != null && (
              <span
                className="ml-auto text-2xs rounded-full px-1.5 py-0.5 shrink-0"
                style={{ backgroundColor: l.trackColor ?? 'var(--color-bg-raised)', color: l.trackColor != null ? 'var(--color-floor)' : 'var(--color-text)' }}
              >
                {l.trackName}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

function TrackChoiceModal({
  tracks,
  onChoose,
  onLeave
}: {
  tracks: Array<{ name: string; color: string | null }>
  onChoose: (trackName: string) => void
  onLeave: () => void
}): React.JSX.Element {
  return (
    <Dialog open onOpenChange={(open) => !open && onLeave()}>
      <DialogContent
        size="sm"
        title="Choose your path"
        description="This course splits here."
        onPointerDownOutside={(e) => e.preventDefault()}
      >
        <div className="flex flex-col gap-2">
          {tracks.map((t) => (
            <Button key={t.name} variant="outline" onClick={() => onChoose(t.name)}>
              {t.name}
            </Button>
          ))}
          <Button variant="ghost" onClick={onLeave}>
            Back to courses
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function LessonBodyBlocks({
  blocks,
  isRealProjectCourse,
  onLessonComplete
}: {
  blocks: LessonBlock[]
  isRealProjectCourse: boolean
  onLessonComplete: () => void
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-4">
      {blocks.map((block) => {
        if (block.kind === 'text') {
          return (
            <p
              key={block.id}
              className="text-sm leading-relaxed whitespace-pre-wrap"
              style={{ color: 'var(--color-text-muted)' }}
            >
              {block.textBody}
            </p>
          )
        }
        if (block.kind === 'code-task') {
          return (
            <LessonCodeTaskPanel
              key={block.id}
              codeTaskLessonId={block.codeTaskLessonId ?? block.id}
              isRealProjectCourse={isRealProjectCourse}
              onAllStagesPassed={onLessonComplete}
            />
          )
        }
        return <LessonQuiz key={block.id} questions={block.questions ?? []} onPassed={onLessonComplete} />
      })}
    </div>
  )
}

export function CoursePlayer({ courseId }: { courseId: string }): React.JSX.Element {
  const navigate = useNavigate()
  const [course, setCourse] = useState<CourseSummary | null>(null)
  const [sidebar, setSidebar] = useState<PlayerSidebar | null>(null)
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null)
  const [blocks, setBlocks] = useState<LessonBlock[]>([])
  const [needsRealProjectChoice, setNeedsRealProjectChoice] = useState(false)

  const reloadSidebar = useCallback(() => {
    void window.shopfloor.courses.getSidebar(courseId).then((s) => {
      setSidebar(s)
      setSelectedLessonId((prev) => {
        if (prev != null && s.lessons.some((l) => l.id === prev && l.status !== 'locked')) return prev
        return s.lessons.find((l) => l.status === 'current')?.id ?? s.lessons.find((l) => l.status !== 'locked')?.id ?? null
      })
    })
  }, [courseId])

  useEffect(() => {
    void window.shopfloor.courses.get(courseId).then(setCourse)
    void window.shopfloor.courses.getEnrollment(courseId).then((e) => {
      void window.shopfloor.courses.get(courseId).then((c) => {
        if (c?.sandboxMode === 'real-project' && e.realProjectId == null) {
          setNeedsRealProjectChoice(true)
        }
      })
    })
    reloadSidebar()
  }, [courseId, reloadSidebar])

  useEffect(() => {
    if (selectedLessonId == null) {
      setBlocks([])
      return
    }
    void window.shopfloor.lessonContent.listBlocks(selectedLessonId).then(setBlocks)
  }, [selectedLessonId])

  const selectedLesson = useMemo(
    () => sidebar?.lessons.find((l) => l.id === selectedLessonId) ?? null,
    [sidebar, selectedLessonId]
  )

  const visibleLessons = useMemo(() => sidebar?.lessons.filter((l) => l.status !== 'locked') ?? [], [sidebar])
  const selectedPos = visibleLessons.findIndex((l) => l.id === selectedLessonId)

  function handleCompleteLesson(): void {
    if (selectedLessonId == null) return
    void window.shopfloor.courses.completeLesson(courseId, selectedLessonId).then(reloadSidebar)
  }

  const canFinishByReading = selectedLesson?.completionKind === 'view' && selectedLesson.status !== 'done'

  // Reading a lesson finishes it, so moving on is what marks it.
  async function handleNext(): Promise<void> {
    if (!canFinishByReading || selectedLessonId == null) {
      setSelectedLessonId(visibleLessons[selectedPos + 1]?.id ?? null)
      return
    }
    await window.shopfloor.courses.completeLesson(courseId, selectedLessonId)
    const next = await window.shopfloor.courses.getSidebar(courseId)
    setSidebar(next)
    const after = next.lessons.slice(next.lessons.findIndex((l) => l.id === selectedLessonId) + 1)
    setSelectedLessonId(after.find((l) => l.status !== 'locked')?.id ?? selectedLessonId)
  }

  function handleChooseTrack(trackName: string): void {
    void window.shopfloor.courses.chooseTrack(courseId, trackName).then(reloadSidebar)
  }

  function handleChooseRealProject(projectId: string): void {
    void window.shopfloor.courses.setRealProject(courseId, projectId).then(() => setNeedsRealProjectChoice(false))
  }

  if (sidebar == null || course == null) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <span className="text-sm" style={{ color: 'var(--color-text-faint)' }}>
          Loading course…
        </span>
      </div>
    )
  }

  if (needsRealProjectChoice) {
    return <RealProjectPicker onChoose={handleChooseRealProject} onBack={() => navigate('/learn')} />
  }

  return (
    <div className="h-full flex flex-col" style={{ backgroundColor: 'var(--color-bg)' }}>
      <div className="flex items-center justify-between px-5 py-3" style={{ borderBottom: '1px solid var(--color-border)' }}>
        <div>
          <button onClick={() => navigate('/learn')} className="text-xs mb-0.5" style={{ color: 'var(--color-text-muted)' }}>
            ← All courses
          </button>
          <div className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
            {sidebar.courseTitle}
          </div>
        </div>
        <div className="flex items-center gap-1 text-xs" style={{ color: 'var(--color-text-muted)' }}>
          <GraduationCap size={14} /> {sidebar.completedLessons} of {sidebar.totalLessons} lessons complete
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
        <Sidebar lessons={sidebar.lessons} selectedId={selectedLessonId} onSelect={setSelectedLessonId} />

        <div className="flex-1 p-6 max-w-[72ch] overflow-y-auto">
          {sidebar.courseComplete ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center">
              <PartyPopper size={36} color="var(--color-success)" />
              <div className="mt-3 text-base font-medium" style={{ color: 'var(--color-text)' }}>
                Course complete
              </div>
              <div className="text-sm mt-1" style={{ color: 'var(--color-text-muted)' }}>
                You finished all {sidebar.totalLessons} lessons. Nice work.
              </div>
            </div>
          ) : selectedLesson == null ? (
            <div className="text-sm" style={{ color: 'var(--color-text-faint)' }}>
              Select a lesson from the sidebar.
            </div>
          ) : (
            <>
              <h2 className="text-base font-semibold mb-3" style={{ color: 'var(--color-text)' }}>
                {selectedLesson.title}
              </h2>
              <LessonBodyBlocks
                blocks={blocks}
                isRealProjectCourse={course.sandboxMode === 'real-project'}
                onLessonComplete={handleCompleteLesson}
              />
            </>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between px-5 py-3" style={{ borderTop: '1px solid var(--color-border)' }}>
        <button
          disabled={selectedPos <= 0}
          onClick={() => setSelectedLessonId(visibleLessons[selectedPos - 1]?.id ?? null)}
          className="inline-flex items-center gap-1 text-sm disabled:opacity-40"
          style={{ color: 'var(--color-text-muted)' }}
        >
          <ChevronLeft size={14} /> Previous
        </button>
        <button
          disabled={!canFinishByReading && (selectedPos < 0 || selectedPos >= visibleLessons.length - 1)}
          onClick={() => void handleNext()}
          className="inline-flex items-center gap-1 text-sm rounded-md px-3 py-1.5 disabled:opacity-40"
          style={{ backgroundColor: 'var(--color-accent)', color: 'var(--color-on-accent)' }}
        >
          {canFinishByReading && sidebar.lessons.at(-1)?.id === selectedLessonId ? 'Finish' : 'Next'} <ChevronRight size={14} />
        </button>
      </div>

      {sidebar.trackChoice != null && <TrackChoiceModal tracks={sidebar.trackChoice.tracks} onChoose={handleChooseTrack} onLeave={() => navigate('/learn')} />}
    </div>
  )
}
