import * as React from 'react'
import { ChevronLeft } from 'lucide-react'
import { BUILT_TOOLS, findTool, type BuiltTool } from '@shared/tools'
import { ToolList } from '../tools/ToolPicker'
import { Button } from '../ui/Button'
import { Dialog, DialogContent } from '../ui/Dialog'

/** Chooses which actions of Shopfloor's tools an agent may use. Saved as `tool/action`. */
export function AgentToolDialog({
  chosen,
  onChange,
  onClose
}: {
  chosen: string[]
  onChange: (names: string[]) => void
  onClose: () => void
}): React.JSX.Element {
  const [tool, setTool] = React.useState<BuiltTool | null>(null)
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent
        size="sm"
        title={tool != null ? tool.name : 'Choose a tool for the agent'}
        footer={tool != null && <Button size="sm" onClick={onClose}>Done</Button>}
      >
        {tool == null ? (
          <ToolList tools={BUILT_TOOLS} onPick={({ id }) => setTool(findTool(id) ?? null)} />
        ) : (
          <div className="flex flex-col gap-3">
            <Button variant="ghost" size="sm" className="-ml-3 self-start" leftIcon={<ChevronLeft size={14} />} onClick={() => setTool(null)}>
              Back
            </Button>
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-2 text-sm text-text-muted">What the agent may do</legend>
              {tool.actions.map((action) => {
                const name = `${tool.id}/${action.id}`
                return (
                  <label key={action.id} className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 accent-accent"
                      checked={chosen.includes(name)}
                      onChange={(e) => onChange(e.target.checked ? [...chosen, name] : chosen.filter((other) => other !== name))}
                    />
                    <span>
                      {action.name}
                      <span className="block text-xs text-text-muted">
                        {action.summary}
                        {action.approval != null && ` The run asks you each time. ${action.approval}`}
                      </span>
                    </span>
                  </label>
                )
              })}
            </fieldset>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
