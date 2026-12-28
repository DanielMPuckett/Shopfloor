import * as React from 'react'

export interface PipelineChoice {
  /** The pipeline to run. */
  name: string
  names: string[]
  choose: (name: string) => void
  /** Makes the current choice the one to start with next time. */
  remember: () => void
}

const storageKey = (projectId: string): string => `shopfloor:last-pipeline:${projectId}`

/** What to offer first: the wanted pipeline if it is still there, then `default`, then any. */
export function firstPipeline(names: string[], wanted: string | null | undefined): string {
  if (wanted != null && names.includes(wanted)) return wanted
  return names.includes('default') ? 'default' : (names[0] ?? 'default')
}

/** Which of a project's pipelines to run. Starts with `preferred`, or else the one used last. */
export function usePipelineChoice(projectId: string, projectPath?: string, preferred?: string | null): PipelineChoice {
  const [names, setNames] = React.useState<string[]>(['default'])
  const [chosen, setChosen] = React.useState<string | null>(null)

  React.useEffect(() => {
    setChosen(null)
    if (projectPath == null) return
    let current = true
    window.shopfloor.pipeline
      .load(projectPath)
      .then((ast) => {
        if (current) setNames(Object.keys(ast.pipelines))
      })
      .catch(() => {
        // An unreadable file is reported when the run starts.
        if (current) setNames(['default'])
      })
    return () => {
      current = false
    }
  }, [projectPath])

  const name = firstPipeline(names, chosen ?? preferred ?? localStorage.getItem(storageKey(projectId)))
  return {
    name,
    names,
    choose: setChosen,
    remember: () => localStorage.setItem(storageKey(projectId), name)
  }
}
