import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@components/ui/DropdownMenu'
import { StateLabel } from '@components/ui/StateLabel'
import { errorReason } from '@renderer/lib/error-reason'
import { toolScreen } from '@renderer/lib/send-to'
import type { Project, ToolLessonProgress } from '@shared/ipc-types'
import { findTool } from '@shared/tools'
import { useAppStore } from '@stores/appStore'
import { TOOL_LESSONS } from '.'
import { LEVELS, type ToolLesson } from './lesson'
import { LESSON_PARAM } from './LessonPanel'

const LINK = 'group min-w-0 flex-1 text-left disabled:cursor-not-allowed'

function LessonRow({ lesson, progress, projects }: { lesson: ToolLesson; progress: ToolLessonProgress | undefined; projects: Project[] }): React.JSX.Element {
  const navigate = useNavigate()
  const open = (project: Project): void => void navigate(`${toolScreen(project.id, lesson.tool)}?${LESSON_PARAM}=${lesson.id}`)
  const name = (
    <>
      <span className="text-sm font-semibold text-text group-hover:underline">{lesson.title}</span>
      <span className="block truncate text-sm text-text-muted">{findTool(lesson.tool)?.name}</span>
    </>
  )
  const { stepsDone = 0, finishedAt = null } = progress ?? {}
  return (
    <li aria-label={lesson.title} className="flex items-center gap-6 py-3">
      {projects.length > 1 ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={LINK}>{name}</button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {projects.map((project) => (
              <DropdownMenuItem key={project.id} onSelect={() => open(project)}>In {project.name}</DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <button type="button" className={LINK} disabled={projects.length === 0} onClick={() => open(projects[0])}>{name}</button>
      )}
      <span className="w-28 text-sm capitalize text-text-muted">{lesson.level}</span>
      <span className="w-24 text-sm text-text-muted">{lesson.minutes} minutes</span>
      <span className="w-32 text-sm text-text-muted">
        {finishedAt != null ? <StateLabel state="done">Finished</StateLabel> : `${stepsDone} of ${lesson.steps.length} steps`}
      </span>
    </li>
  )
}

/** The lessons of the tools, by field and then from beginner to advanced. */
export function LessonList({ lessons = TOOL_LESSONS }: { lessons?: readonly ToolLesson[] }): React.JSX.Element {
  const projects = useAppStore((s) => s.projects)
  const [progress, setProgress] = React.useState<ToolLessonProgress[]>([])
  const [error, setError] = React.useState<string | null>(null)
  React.useEffect(() => {
    window.shopfloor.toolLessons.progress().then(setProgress, (err: unknown) => setError(errorReason(err, 'Your progress could not be read.')))
  }, [])

  const fields = new Map<string, ToolLesson[]>()
  for (const lesson of lessons) {
    const field = findTool(lesson.tool)?.field ?? 'Other'
    fields.set(field, [...(fields.get(field) ?? []), lesson])
  }
  return (
    <section aria-label="Tools" className="mt-6">
      <h2 className="text-sm font-semibold text-text">Tools</h2>
      <p className="text-sm text-text-muted">
        {projects.length === 0 ? 'A lesson opens beside its tool, in one of your projects. Add a project first.' : 'A lesson opens beside its tool, in one of your projects.'}
      </p>
      {error != null && <p role="alert" className="py-2 text-sm text-error">{error}</p>}
      {[...fields].sort(([a], [b]) => a.localeCompare(b)).map(([field, own]) => (
        <section key={field} aria-label={field} className="mt-4">
          <h3 className="border-b border-border pb-1 text-xs font-semibold text-text-muted">{field}</h3>
          <ul className="divide-y divide-border">
            {[...own].sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.title.localeCompare(b.title)).map((lesson) => (
              <LessonRow key={lesson.id} lesson={lesson} progress={progress.find((p) => p.lessonId === lesson.id)} projects={projects} />
            ))}
          </ul>
        </section>
      ))}
    </section>
  )
}
