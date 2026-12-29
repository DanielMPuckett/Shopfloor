import * as React from 'react'
import { Sparkles } from 'lucide-react'
import type { LibraryItemKind } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { Textarea } from '@components/ui/Textarea'
import { errorReason } from '@renderer/lib/error-reason'
import { applyProposal, discardProposal, INITIAL_ASSISTANT_STATE, receiveError, receiveProposal, startRequest, type AssistantState } from './assistantGate'
import { DiffLines } from './DiffLines'

export interface WritingAssistantProps {
  kind: LibraryItemKind
  content: string
  projectPath?: string
  /** Called when the person applies a suggestion. Nothing else changes the text. */
  onApply: (content: string) => void
}

/** Drafts or reviews the text of a library item, and shows the changes before they are made. */
export function WritingAssistant({ kind, content, projectPath, onApply }: WritingAssistantProps): React.JSX.Element {
  const [instruction, setInstruction] = React.useState('')
  const [state, setState] = React.useState<AssistantState>(INITIAL_ASSISTANT_STATE)

  async function ask(): Promise<void> {
    setState(startRequest())
    try {
      const result = await window.shopfloor.library.suggestContent(kind, content, instruction.trim(), projectPath)
      const { ok, content: suggested, message } = result
      setState(ok && suggested !== undefined ? receiveProposal(content, suggested) : receiveError(message ?? 'There is no suggestion.'))
    } catch (err) {
      setState(receiveError(errorReason(err, 'There is no suggestion.')))
    }
  }

  function apply(): void {
    const applied = applyProposal(state)
    if (applied == null) return
    onApply(applied.content)
    setState(applied.nextState)
    setInstruction('')
  }

  return (
    <section aria-label="Writing assistant" className="border-t border-border pt-4">
      <h3 className="mb-2 text-sm font-semibold text-text">Writing assistant</h3>
      {state.status === 'proposed' ? (
        <div className="flex flex-col gap-3">
          <DiffLines lines={state.diff ?? []} />
          <div className="flex gap-2">
            <Button size="sm" onClick={apply}>Apply</Button>
            <Button size="sm" variant="ghost" onClick={() => setState(discardProposal())}>Discard</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-start gap-2">
          <div className="w-full">
            <Textarea
              className="min-h-[56px]"
              aria-label="What should it write or change?"
              placeholder="What should it write or change?"
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
            />
          </div>
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Sparkles size={14} />}
            loading={state.status === 'loading'}
            disabled={state.status === 'loading' || instruction.trim() === ''}
            onClick={() => void ask()}
          >
            Suggest
          </Button>
          {state.status === 'error' && <p role="alert" className="text-sm text-error">{state.errorMessage}</p>}
        </div>
      )}
    </section>
  )
}
