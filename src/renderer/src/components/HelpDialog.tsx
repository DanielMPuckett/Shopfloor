import * as React from 'react'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { StateLabel, WORK_STATE, type WorkState } from '@components/ui/StateLabel'
import { STEP_KINDS } from './pipeline/stepKinds'

const SHORTCUTS: Array<[string, string]> = [
  ['Ctrl+K', 'Go to a project or screen'],
  ['Ctrl+Enter', 'Start the task you are writing'],
  ['Arrow keys', 'Move between tasks, files and pipeline tabs'],
  ['F2 / Delete', 'Rename or remove the selected pipeline']
]

export function HelpDialog({
  open,
  onClose,
  returnFocusTo
}: {
  open: boolean
  onClose: () => void
  /** The menu item that opened this is gone by the time it closes. */
  returnFocusTo?: React.RefObject<HTMLElement | null>
}): React.JSX.Element {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        title="Help"
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          returnFocusTo?.current?.focus()
        }}
      >
        <div className="flex flex-col gap-5 text-sm">
          <section>
            <h3 className="mb-2 font-semibold">Pipelines</h3>
            <p className="mb-2 text-text-muted">
              A pipeline is a set of steps joined by their ports. A step’s output port feeds the next step’s input port.
              Rules on a step are checked every time it runs.
            </p>
            <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
              {STEP_KINDS.map((kind) => (
                <React.Fragment key={kind.label}>
                  <dt>{kind.label}</dt>
                  <dd className="text-text-muted">{kind.description}</dd>
                </React.Fragment>
              ))}
            </dl>
          </section>
          <section>
            <h3 className="mb-2 font-semibold">States</h3>
            <div className="flex flex-wrap gap-4">
              {(Object.keys(WORK_STATE) as WorkState[]).map((state) => (
                <StateLabel key={state} state={state} />
              ))}
            </div>
          </section>
          <section>
            <h3 className="mb-2 font-semibold">Keyboard</h3>
            <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
              {SHORTCUTS.map(([keys, what]) => (
                <React.Fragment key={keys}>
                  <dt>
                    <kbd className="font-mono text-xs">{keys}</kbd>
                  </dt>
                  <dd className="text-text-muted">{what}</dd>
                </React.Fragment>
              ))}
            </dl>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
