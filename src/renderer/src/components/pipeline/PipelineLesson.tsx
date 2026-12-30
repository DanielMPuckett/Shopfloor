import * as React from 'react'
import { useSearchParams } from 'react-router-dom'
import { TOOL_LESSONS } from '@components/tools/lessons'
import { LESSON_PARAM, LessonPanel } from '@components/tools/lessons/LessonPanel'
import type { ToolLesson } from '@components/tools/lessons/lesson'
import type { VaultLessonState } from '@components/tools/lessons/vault'
import { isGoing, type FollowedRun } from '@renderer/lib/use-followed-run'
import { useRunMessages } from '@renderer/lib/use-run-messages'
import type { Pipeline } from '@shared/pipeline-types'
import { withGraph } from '@shared/pipeline-graph'
import { usePipelineStore } from '@stores/pipelineStore'
import { secretsOf } from '@shared/vault'

interface PipelineLessonProps {
  projectId: string
  pipelines: Record<string, Pipeline>
  followed: FollowedRun | null
  projectPath: string
}

/** The lesson of a tool that leads here, beside the flowchart. */
export function PipelineLesson(props: PipelineLessonProps): React.JSX.Element | null {
  const [params] = useSearchParams()
  const lesson = TOOL_LESSONS.find(({ id }) => id === params.get(LESSON_PARAM))
  return lesson == null ? null : <Beside lesson={lesson} {...props} />
}

function Beside({ lesson, projectId, pipelines, followed, projectPath }: PipelineLessonProps & { lesson: ToolLesson }): React.JSX.Element {
  const run = followed != null && !isGoing(followed.run) ? followed.run : undefined
  const messages = useRunMessages(run?.id, projectPath, run?.status ?? null)
  const state: VaultLessonState = {
    steps: Object.values(pipelines).flatMap(({ steps, nodes }) => (nodes ?? steps.map((step) => ({ step }))).map(({ step }) => ({ command: 'command' in step ? String(step.command) : '', refs: Object.values(secretsOf(step)) }))),
    ...(run != null && messages.length > 0 ? { run: { id: run.id, output: messages.map(({ content }) => content).join('\n') } } : {})
  }
  /** A step with the command to practise on, in a pipeline of its own. */
  async function makePractice(): Promise<void> {
    const command = await window.shopfloor.toolLessons.practice(projectId, lesson.id)
    let name = 'practice'
    for (let n = 2; Object.hasOwn(pipelines, name); n++) name = `practice-${n}`
    usePipelineStore.getState().restorePipeline(name, withGraph({ steps: [{ type: 'run-shell', name: 'print-key', command }] }))
  }
  return <LessonPanel toolId={lesson.tool} state={state} here="pipelines" onMake={makePractice} />
}
