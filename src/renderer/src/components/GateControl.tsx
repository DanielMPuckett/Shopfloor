import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import type { GateDecisionPayload, RunPause } from '@shared/ipc-types'
import { errorReason } from '@renderer/lib/error-reason'
import { useVault } from '@renderer/lib/use-vault'
import { OpenVault, UnlockForm } from './tools/vault/OpenVault'
import { Button } from './ui/Button'
import { Input } from './ui/Input'
import { toast } from './ui/Toast'

export interface GatePrompt {
  prompt?: string
  approveLabel?: string
  rejectLabel?: string
  /** Why the run paused (`StopGateKind`). */
  kind?: string
}

/** What a pause without its own prompt is asking. */
const GATE_QUESTION: Record<string, string> = {
  'manual-takeover': 'This step is yours. Work in the run’s own copy of the project, then continue the run.',
  'risky-action': 'This step is marked as risky. Let it run?',
  'budget-exceeded': 'This run has used its token budget. Continue anyway?',
  'judgment-call': 'This step needs your judgment. Accept the result?',
  'stuck-retry': 'This step keeps failing. Continue anyway?',
  'handoff-stop': 'Start the next pipeline?',
  'file-overlap': 'Another run has changed a file this step wants to write. Continue?',
  'tool-approval': 'This step wants to use a tool that needs your approval. Allow it?',
  'secret-use': 'This step wants to use a secret from the vault. Allow it?',
  'vault-locked': 'This step needs the vault, which is locked. Unlock it to go on.',
  'rule-override': 'This step broke a rule. Let it pass?'
}

/** The run goes on by itself once the vault is open. */
function VaultToUnlock(): React.JSX.Element | null {
  const { state } = useVault()
  if (state == null || state.unlocked) return null
  // It takes no focus: the person may be typing elsewhere when a run stops here.
  return state.damage != null ? <OpenVault state={state} /> : <UnlockForm state={state} />
}

export function pauseToGatePrompt(pause: RunPause): GatePrompt {
  let context: Partial<GatePrompt> = {}
  try {
    context = JSON.parse(pause.contextJson) as Partial<GatePrompt>
  } catch {
    // Unreadable context only loses the custom wording, not the buttons.
  }
  return {
    prompt: context.prompt, approveLabel: context.approveLabel, rejectLabel: context.rejectLabel, kind: pause.gateKind,
  }
}

interface GateControlProps {
  projectId: string
  runId: string
  stepName: string
  gatePrompt: GatePrompt
  onResolved: () => void
}

/** Asks what a paused step needs from the person, and passes the answer on to the run. */
export function GateControl({ projectId, runId, stepName, gatePrompt, onResolved }: GateControlProps): React.JSX.Element {
  const navigate = useNavigate()
  const [resolving, setResolving] = React.useState(false)
  const [reason, setReason] = React.useState('')
  const [reasonMissing, setReasonMissing] = React.useState(false)
  const { kind } = gatePrompt
  const question = kind != null ? GATE_QUESTION[kind] : undefined
  const isRule = kind === 'rule-override'

  async function resolve(decision: GateDecisionPayload['decision']): Promise<void> {
    setResolving(true)
    try {
      const answer = { runId, stepName, decision, ...(isRule ? { reason: reason.trim() } : {}) }
      if (await window.shopfloor.runs.resolveGate(answer)) onResolved()
    } catch (err) {
      toast.error('The run did not get your answer', { description: errorReason(err, 'Please try again.') })
    } finally {
      setResolving(false)
    }
  }

  return (
    <div className="flex flex-col items-start gap-2" onClick={(e) => e.stopPropagation()}>
      {/* A rule's own words say what was broken, not what to decide. */}
      {isRule && gatePrompt.prompt != null && <p className="text-sm">{gatePrompt.prompt}</p>}
      {(isRule ? question : (gatePrompt.prompt ?? question)) != null && (
        <p className="whitespace-pre-line text-sm text-text-muted">{isRule ? question : (gatePrompt.prompt ?? question)}</p>
      )}
      {isRule && (
        <Input
          aria-label="Why it may pass"
          placeholder="Why it may pass"
          value={reason}
          error={reasonMissing ? 'Say why first' : undefined}
          onChange={(e) => {
            setReason(e.target.value)
            setReasonMissing(false)
          }}
        />
      )}
      {kind === 'vault-locked' && <VaultToUnlock />}
      {kind === 'manual-takeover' ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => navigate(`/projects/${projectId}/runs/${runId}/code`)}>
            Open the run’s copy
          </Button>
          <Button size="sm" data-testid="manual-takeover-human-resolved" disabled={resolving} onClick={() => void resolve('human-resolved')}>
            I did this step
          </Button>
          <Button size="sm" variant="outline" data-testid="human-gate-approve" disabled={resolving} onClick={() => void resolve('approve')}>
            Hand it back
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {kind !== 'vault-locked' && (
            <Button
              size="sm"
              data-testid="human-gate-approve"
              disabled={resolving}
              onClick={() => {
                if (isRule && reason.trim() === '') setReasonMissing(true)
                else void resolve('approve')
              }}
            >
              {gatePrompt.approveLabel ?? (isRule ? 'Let it pass' : 'Approve')}
            </Button>
          )}
          <Button size="sm" variant="outline" data-testid="human-gate-reject" disabled={resolving} onClick={() => void resolve('reject')}>
            {gatePrompt.rejectLabel ?? (isRule ? 'Don’t let it pass' : 'Reject')}
          </Button>
        </div>
      )}
    </div>
  )
}

interface TakeOverButtonProps {
  runId: string
  stepName: string
}

/** Interrupts a step that is running, so that the person can do it. */
export function TakeOverButton({ runId, stepName }: TakeOverButtonProps): React.JSX.Element {
  // Until the step has let go. The button goes away once the run waits for the person.
  const [asked, setAsked] = React.useState(false)
  return (
    <Button
      size="sm"
      variant="outline"
      aria-label={`Take over ${stepName}`}
      loading={asked}
      disabled={asked}
      onClick={(e) => {
        e.stopPropagation()
        setAsked(true)
        window.shopfloor.runs.manualTakeover(runId, stepName).catch((err: unknown) => {
          setAsked(false)
          toast.error('Could not take over this step', { description: errorReason(err, 'Please try again.') })
        })
      }}
    >
      Take over
    </Button>
  )
}
