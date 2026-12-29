import * as React from 'react'
import { ArrowLeft, Download, Play, Plus } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type {
  CourseSandboxMode,
  CourseSummary,
  CourseTrackDefinition,
  LessonBlockInput,
  LessonGraph,
  LessonGraphNode,
  TutorRuleInput
} from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { StateLabel } from '@components/ui/StateLabel'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { useAutosave } from '@renderer/lib/use-autosave'
import { cn } from '@renderer/lib/utils'
import { CourseSettingsPanel } from './CourseSettingsPanel'
import { LessonBlocks } from './LessonBlocks'
import { LessonFields } from './LessonFields'
import { LessonMap } from './LessonMap'
import { completionKindOf, edgesWithout, newLesson } from './lessonGraph'

type Tab = 'lessons' | 'settings'
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'lessons', label: 'Lessons' },
  { id: 'settings', label: 'Settings' }
]

interface Loaded {
  course: CourseSummary
  graph: LessonGraph
  tracks: CourseTrackDefinition[]
  rules: TutorRuleInput[]
}

async function load(courseId: string): Promise<Loaded> {
  const { courses, tutorRules } = window.shopfloor
  const course = await courses.get(courseId)
  if (course == null) throw new Error('This course no longer exists.')
  if (course.source === 'set') throw new Error('This course comes with Shopfloor. Make a copy of it in Learn to edit it.')
  const [graph, tracks, rules] = await Promise.all([
    courses.getGraph(courseId),
    courses.getTrackDefinitions(courseId),
    course.defaultTutorRulesRef == null ? [] : tutorRules.get(course.defaultTutorRulesRef)
  ])
  return { course, graph, tracks, rules: (rules ?? []).map(({ tier, label }) => ({ tier, label })) }
}

/** Makes and changes a course. Everything saves itself. */
export function CourseBuilder({ courseId }: { courseId: string }): React.JSX.Element {
  const navigate = useNavigate()
  const [loaded, setLoaded] = React.useState<Loaded | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [tab, setTab] = React.useState<Tab>('lessons')
  const [lessonId, setLessonId] = React.useState<string | null>(null)
  const autosave = useAutosave()
  const { state, queue, flush } = autosave

  React.useEffect(() => {
    let showing = true
    load(courseId)
      .then((l) => {
        if (!showing) return
        setLoaded(l)
        setLessonId(l.graph.nodes.at(0)?.id ?? null)
      })
      .catch((err: unknown) => showing && setError(errorReason(err, 'The course could not be read.')))
    return () => {
      showing = false
    }
  }, [courseId])

  if (loaded == null) {
    return (
      <div className="flex flex-col items-start gap-3 p-6 text-sm">
        {error == null ? <p className="text-text-muted">Loading…</p> : <p role="alert" className="text-error">{error}</p>}
        <Button variant="outline" size="sm" onClick={() => navigate('/learn')}>All courses</Button>
      </div>
    )
  }

  const { course, graph, tracks, rules } = loaded
  const { courses, tutorRules } = window.shopfloor
  const lesson = graph.nodes.find((n) => n.id === lessonId)
  const ownProject = course.sandboxMode === 'real-project'

  const patch = (next: Partial<Loaded>): void => setLoaded((l) => (l == null ? l : { ...l, ...next }))

  function changeCourse(details: { title?: string; description?: string }): void {
    const next = { ...course, ...details }
    patch({ course: next })
    queue('course', () => courses.update(courseId, { title: next.title, description: next.description ?? '' }))
  }

  function changeGraph(next: LessonGraph): void {
    patch({ graph: next })
    queue('graph', () =>
      courses.saveGraph(
        courseId,
        next.nodes.map((n) => ({ ...n, title: n.title.trim() === '' ? 'Untitled lesson' : n.title })),
        next.edges
      )
    )
  }

  function changeLesson(id: string, change: Partial<LessonGraphNode>): void {
    changeGraph({ ...graph, nodes: graph.nodes.map((n) => (n.id === id ? { ...n, ...change } : n)) })
  }

  function addLesson(): void {
    const added = newLesson(`Lesson ${graph.nodes.length + 1}`)
    const edges = lesson == null ? graph.edges : [...graph.edges, { fromLessonId: lesson.id, toLessonId: added.id }]
    changeGraph({ nodes: [...graph.nodes, added], edges })
    setLessonId(added.id)
  }

  function deleteLesson(id: string): void {
    const before = graph.edges.find((e) => e.toLessonId === id)?.fromLessonId
    const nodes = graph.nodes.filter((n) => n.id !== id)
    changeGraph({ nodes, edges: edgesWithout(id, graph.edges) })
    autosave.drop(`lesson:${id}:`)
    queue(`delete-lesson:${id}`, () => courses.deleteLesson(id))
    setLessonId(before ?? nodes.at(0)?.id ?? null)
  }

  function changeBlocks(id: string, blocks: LessonBlockInput[]): void {
    const completionKind = completionKindOf(blocks)
    if (graph.nodes.find((n) => n.id === id)?.completionKind !== completionKind) changeLesson(id, { completionKind })
    queue(`lesson:${id}:blocks`, () => window.shopfloor.lessonContent.saveBlocks(id, blocks))
  }

  /** Changes the tracks, and the lessons that are in one of them. */
  function changeTracks(next: CourseTrackDefinition[], from?: string, to: string | null = null): void {
    patch({ tracks: next })
    queue('tracks', () => courses.saveTrackDefinitions(courseId, next))
    if (from == null) return
    changeGraph({ ...graph, nodes: graph.nodes.map((n) => (n.trackName === from ? { ...n, trackName: to, trackColor: null } : n)) })
  }

  function addTrack(): void {
    let number = tracks.length + 1
    while (tracks.some((t) => t.name === `Track ${number}`)) number++
    changeTracks([...tracks, { name: `Track ${number}`, color: '' }])
  }

  function changeRules(next: TutorRuleInput[]): void {
    const id = course.defaultTutorRulesRef ?? crypto.randomUUID()
    patch({ rules: next, course: { ...course, defaultTutorRulesRef: id } })
    queue('rules', async () => {
      await tutorRules.save(id, next)
      await courses.setDefaultTutorRulesRef(courseId, id)
    })
  }

  async function play(): Promise<void> {
    if (await flush()) void navigate(`/learn/${courseId}`)
  }

  async function exportCourse(): Promise<void> {
    if (!(await flush())) return
    try {
      const filePath = await courses.openExportDialog(course.title)
      if (filePath == null) return
      await courses.export(courseId, filePath)
      toast.success('The course was exported. Import the file in Learn on another computer.')
    } catch (err) {
      toast.error(errorReason(err, 'The course could not be exported.'))
    }
  }

  async function deleteCourse(): Promise<void> {
    await flush()
    try {
      await courses.delete(courseId)
      void navigate('/learn')
    } catch (err) {
      toast.error(errorReason(err, 'The course could not be deleted.'))
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-border px-4 py-2">
        <Button variant="ghost" size="icon" aria-label="All courses" onClick={() => navigate('/learn')}>
          <ArrowLeft size={16} />
        </Button>
        <div className="w-80">
          <Input aria-label="Course title" className="font-semibold" value={course.title} onChange={(e) => changeCourse({ title: e.target.value })} />
        </div>
        <nav aria-label="Course" className="flex gap-1">
          {TABS.map(({ id, label }) => (
            <Button key={id} size="sm" variant={tab === id ? 'secondary' : 'ghost'} aria-pressed={tab === id} onClick={() => setTab(id)}>
              {label}
            </Button>
          ))}
        </nav>
        {tab === 'lessons' && (
          <Button variant="outline" size="sm" leftIcon={<Plus size={14} />} onClick={addLesson}>
            Add lesson
          </Button>
        )}
        <div role="status" className="ml-auto flex min-w-0 items-center gap-2 text-sm">
          {state.kind === 'failed' ? (
            <>
              <StateLabel state="failed" className="min-w-0 whitespace-normal">Not saved: {state.reason}</StateLabel>
              <Button size="sm" variant="outline" onClick={() => void flush()}>Try again</Button>
            </>
          ) : (
            <span className="text-text-muted">{state.kind === 'saved' ? 'Saved' : 'Saving…'}</span>
          )}
        </div>
        <Button variant="outline" size="sm" leftIcon={<Download size={14} />} disabled={graph.nodes.length === 0} onClick={() => void exportCourse()}>
          Export
        </Button>
        <Button size="sm" leftIcon={<Play size={14} />} disabled={graph.nodes.length === 0} onClick={() => void play()}>
          Play
        </Button>
      </header>

      {tab === 'settings' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <CourseSettingsPanel
            description={course.description ?? ''}
            sandboxMode={ownProject ? 'real-project' : 'sandbox'}
            tracks={tracks}
            rules={rules}
            onDescription={(description) => changeCourse({ description })}
            onSandboxMode={(mode: CourseSandboxMode) => {
              patch({ course: { ...course, sandboxMode: mode } })
              queue('mode', () => courses.setSandboxMode(courseId, mode))
            }}
            onAddTrack={addTrack}
            onRenameTrack={(from, to) => changeTracks(tracks.map((t) => (t.name === from ? { ...t, name: to } : t)), from, to)}
            onRemoveTrack={(name) => changeTracks(tracks.filter((t) => t.name !== name), name)}
            onRules={changeRules}
            onDelete={() => void deleteCourse()}
          />
        </div>
      ) : (
        <>
          <div className={cn('border-b border-border', lesson == null ? 'flex-1' : 'h-56 shrink-0')}>
            <LessonMap nodes={graph.nodes} edges={graph.edges} selectedId={lessonId} onSelect={setLessonId} />
          </div>
          {lesson != null && (
            <div className="flex min-h-0 flex-1">
              <div className="w-72 shrink-0 overflow-y-auto border-r border-border p-4">
                <LessonFields
                  key={lesson.id}
                  lesson={lesson}
                  lessons={graph.nodes}
                  edges={graph.edges}
                  tracks={tracks}
                  onChange={(change) => changeLesson(lesson.id, change)}
                  onChangeEdges={(edges) => changeGraph({ ...graph, edges })}
                  onDelete={() => deleteLesson(lesson.id)}
                />
              </div>
              <section aria-label="Lesson content" className="min-w-0 flex-1 overflow-y-auto p-4">
                <LessonBlocks
                  key={lesson.id}
                  courseId={courseId}
                  lessonId={lesson.id}
                  ownProject={ownProject}
                  autosave={autosave}
                  onChange={(blocks) => changeBlocks(lesson.id, blocks)}
                />
              </section>
            </div>
          )}
        </>
      )}
    </div>
  )
}
