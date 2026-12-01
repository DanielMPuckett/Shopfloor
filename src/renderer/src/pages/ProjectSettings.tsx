import * as React from 'react'
import { useParams } from 'react-router-dom'
import { useAppStore } from '@stores/appStore'

export function ProjectSettings(): React.JSX.Element {
  const { id } = useParams<{ id: string }>()
  const projects = useAppStore((s) => s.projects)
  const project = projects.find((p) => p.id === id)

  if (!project) {
    return (
      <div
        className="flex h-full items-center justify-center text-text-muted"
      >
        Project not found
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <header
        className="px-6 py-4 border-b border-border"
      >
        <h1 className="text-xl font-semibold text-text">
          {project.name} — Settings
        </h1>
      </header>
      <main
        className="flex-1 flex items-center justify-center text-text-muted"
      >
        Project settings coming soon
      </main>
    </div>
  )
}
