// M2-10: pure state-transition helpers for the library editor's writing
// assistant, kept separate from `LibraryItemEditor.tsx` so the approval gate
// ("a suggestion is never applied without an explicit developer approval
// step") is provable without rendering anything — this repo's vitest setup
// has no RTL/jsdom (see ProjectSetupWizard.test.ts), so UI-logic tests here
// have to be pure-function tests, not component-render tests.
//
// The gate works by construction, not by a flag to remember to check:
// `receiveProposal`/`receiveError`/`startRequest` only ever return
// *assistant* state (`AssistantState`) — none of them can produce real
// editor content. `applyProposal` is the one function that hands back a
// `content` string, and it only does so when `state.status === 'proposed'`,
// reading from `state.proposedContent` (never from anything the caller
// passes in). There is no code path from "a proposal arrived" to "content
// changed" that does not pass through this one explicit call.
import { computeLineDiff, type DiffLine } from './lineDiff'

export type AssistantStatus = 'idle' | 'loading' | 'proposed' | 'error'

export interface AssistantState {
  status: AssistantStatus
  proposedContent?: string
  diff?: DiffLine[]
  errorMessage?: string
}

export const INITIAL_ASSISTANT_STATE: AssistantState = { status: 'idle' }

export function startRequest(): AssistantState {
  return { status: 'loading' }
}

export function receiveProposal(currentContent: string, proposedContent: string): AssistantState {
  return { status: 'proposed', proposedContent, diff: computeLineDiff(currentContent, proposedContent) }
}

export function receiveError(message: string): AssistantState {
  return { status: 'error', errorMessage: message }
}

export function discardProposal(): AssistantState {
  return { status: 'idle' }
}

/**
 * The only function here that can hand back real content. Returns `null`
 * (a no-op) unless there is an actual pending proposal to apply — guards
 * against a stray call applying something when nothing was proposed, or
 * re-applying after a discard.
 */
export function applyProposal(state: AssistantState): { content: string; nextState: AssistantState } | null {
  if (state.status !== 'proposed' || state.proposedContent === undefined) return null
  return { content: state.proposedContent, nextState: { status: 'idle' } }
}
