import * as React from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useAppStore } from '@stores/appStore'
import { PipelineBuilder } from '@components/pipeline/PipelineBuilder'

export function ProjectPipeline(): React.JSX.Element {
  const { id } = useParams<{ id: string }>()
  const [searchParams] = useSearchParams()
  const projects = useAppStore((s) => s.projects)
  const project = projects.find((p) => p.id === id)
  const focusStep = searchParams.get('focusStep') ?? undefined

  if (!project) {
    return (
      <div className="flex h-full items-center justify-center text-text-muted">
        Project not found
      </div>
    )
  }

  return (
    <PipelineBuilder
      projectId={project.id}
      projectPath={project.path}
      focusStep={focusStep}
      openPipeline={searchParams.get('pipeline') ?? undefined}
      openRun={searchParams.get('run') ?? undefined}
    />
  )
}
