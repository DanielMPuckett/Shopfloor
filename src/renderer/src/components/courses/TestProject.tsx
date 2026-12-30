import * as React from 'react'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { useAppStore } from '@stores/appStore'
import { RealProjectPicker } from './RealProjectPicker'

export interface TestProject {
  /** Asks for a project when none is chosen yet. False when the person closes the question. */
  ready: () => Promise<boolean>
  /** Says which project it is, and holds the question. */
  view: React.JSX.Element
}

/** The project in which the author of a course tests its checks. Playing the course uses the same one. */
export function useTestProject(courseId: string): TestProject {
  const projects = useAppStore((s) => s.projects)
  const [projectId, setProjectId] = React.useState<string | null>(null)
  const [answer, setAnswer] = React.useState<{ give: (chosen: boolean) => void } | null>(null)

  React.useEffect(() => {
    let showing = true
    window.shopfloor.courses.getEnrollment(courseId).then(
      ({ realProjectId }) => showing && setProjectId(realProjectId),
      () => {} // It is read again before a test, which reports what is wrong.
    )
    return () => {
      showing = false
    }
  }, [courseId])

  const ask = async (): Promise<boolean> => {
    const chosen = await new Promise<boolean>((give) => setAnswer({ give }))
    setAnswer(null)
    return chosen
  }

  const ready = async (): Promise<boolean> => {
    const { realProjectId } = await window.shopfloor.courses.getEnrollment(courseId)
    setProjectId(realProjectId)
    return realProjectId != null || (await ask())
  }

  const choose = async (id: string): Promise<void> => {
    await window.shopfloor.courses.setRealProject(courseId, id)
    setProjectId(id)
    answer?.give(true)
  }

  const name = projects.find((p) => p.id === projectId)?.name
  const view = (
    <>
      {name != null && (
        <span className="flex items-center gap-1 text-text-muted">
          Project: {name}
          <Button size="sm" variant="ghost" onClick={() => void ask()}>Use another project</Button>
        </span>
      )}
      <Dialog open={answer != null} onOpenChange={() => answer?.give(false)}>
        <DialogContent title="Test the check in a project">
          <RealProjectPicker onChoose={choose} />
        </DialogContent>
      </Dialog>
    </>
  )
  return { ready, view }
}
