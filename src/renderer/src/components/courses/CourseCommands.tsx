import * as React from 'react'
import type { CourseCommand } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { visibleCommand, visibleFile } from '@renderer/lib/visible-command'

/** Shows every command that an imported course wants to run. */
export function CourseCommandsDialog({ commands, onAnswer }: { commands: CourseCommand[]; onAnswer: (allow: boolean) => void }): React.JSX.Element {
  return (
    <Dialog open onOpenChange={() => onAnswer(false)}>
      <DialogContent
        title="Allow this course to run commands?"
        description="It checks your work with these commands. They run on your computer, with the files below them, and can do anything you can, so allow them only if you trust who made the course."
        footer={
          <>
            <Button variant="outline" onClick={() => onAnswer(false)}>Not now</Button>
            <Button onClick={() => onAnswer(true)}>Allow {commands.length === 1 ? 'this command' : `these ${commands.length} commands`}</Button>
          </>
        }
      >
        <ul aria-label="Commands" className="flex flex-col gap-4">
          {commands.map(({ stageId, lessonTitle, command, files }) => (
            <li key={stageId} className="flex flex-col gap-1">
              <span className="text-sm text-text-muted">{lessonTitle}</span>
              <code className="whitespace-pre-wrap break-all bg-floor p-3 font-mono text-xs text-text">{visibleCommand(command)}</code>
              {files.map(({ path, content }) => (
                <details key={path} className="text-sm">
                  <summary className="cursor-pointer text-text-muted">{visibleCommand(path)}</summary>
                  <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all bg-floor p-3 font-mono text-xs text-text">{visibleFile(content)}</pre>
                </details>
              ))}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}

const AllowCommands = React.createContext<() => Promise<boolean>>(async () => true)

/** Call before running a course's command. Asks when the person has not agreed yet, and says whether it may run. */
export const useAllowCommands = (): (() => Promise<boolean>) => React.useContext(AllowCommands)

/** Around the pages of a course. `askAtOnce` asks when the course opens, not only when it wants to run something. */
export function CourseCommands({ courseId, askAtOnce = false, children }: { courseId: string; askAtOnce?: boolean; children: React.ReactNode }): React.JSX.Element {
  const [asking, setAsking] = React.useState<{ commands: CourseCommand[]; answer: (allow: boolean) => void } | null>(null)

  const allow = React.useCallback(async (): Promise<boolean> => {
    const commands = await window.shopfloor.courses.commandsToAllow(courseId)
    if (commands.length === 0) return true
    const agreed = await new Promise<boolean>((answer) => setAsking({ commands, answer }))
    setAsking(null)
    if (agreed) await window.shopfloor.courses.allowCommands(courseId, commands)
    return agreed
  }, [courseId])

  React.useEffect(() => {
    if (askAtOnce) allow().catch((err: unknown) => toast.error(errorReason(err, 'The commands of this course could not be read.')))
  }, [askAtOnce, allow])

  return (
    <AllowCommands.Provider value={allow}>
      {children}
      {asking != null && <CourseCommandsDialog commands={asking.commands} onAnswer={asking.answer} />}
    </AllowCommands.Provider>
  )
}
