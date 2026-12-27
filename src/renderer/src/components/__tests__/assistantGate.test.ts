import { describe, it, expect } from 'vitest'
import {
  INITIAL_ASSISTANT_STATE,
  startRequest,
  receiveProposal,
  receiveError,
  discardProposal,
  applyProposal
} from '../library/assistantGate'

// These tests exist to prove the ticket's acceptance criterion directly:
// "A skill/prompt/persona editor's AI-assistant suggestion is never applied
// without an explicit developer approval step." Since this repo's vitest
// setup has no RTL/jsdom (see ProjectSetupWizard.test.ts), the proof is at
// the pure-state-machine level `LibraryItemEditor.tsx` is built on, not a
// rendered-component test.

describe('assistantGate (M2-10 approval gate)', () => {
  it('starts idle', () => {
    expect(INITIAL_ASSISTANT_STATE).toEqual({ status: 'idle' })
  })

  it('a proposal arriving never changes content — it only produces assistant state', () => {
    const state = receiveProposal('original content', 'proposed content')
    expect(state.status).toBe('proposed')
    expect(state.proposedContent).toBe('proposed content')
    // The only "content"-shaped value here is `proposedContent`, which is
    // inert until `applyProposal` is called — there is no field a careless
    // caller could mistake for "the new saved content".
    expect(Object.keys(state).sort()).toEqual(['diff', 'proposedContent', 'status'])
  })

  it('applyProposal is a no-op (returns null) when nothing has been proposed yet', () => {
    expect(applyProposal(INITIAL_ASSISTANT_STATE)).toBeNull()
    expect(applyProposal(startRequest())).toBeNull()
    expect(applyProposal(receiveError('failed'))).toBeNull()
  })

  it('applyProposal is a no-op after a discard — discarding truly clears the proposal', () => {
    const proposed = receiveProposal('a', 'b')
    const afterDiscard = discardProposal()
    expect(afterDiscard).toEqual({ status: 'idle' })
    // Applying post-discard state (not the pre-discard `proposed` value)
    // must not resurrect the discarded content.
    expect(applyProposal(afterDiscard)).toBeNull()
    // Sanity: the proposal object itself is untouched by discarding (pure
    // functions, no shared mutable state) — applying the one actually
    // still-proposed state still works.
    expect(applyProposal(proposed)).toEqual({ content: 'b', nextState: { status: 'idle' } })
  })

  it('applyProposal hands back exactly the proposed content and resets to idle — the only path that changes content', () => {
    const proposed = receiveProposal('old text', 'new text')
    const result = applyProposal(proposed)

    expect(result).toEqual({ content: 'new text', nextState: { status: 'idle' } })
  })

  it('receiveError never carries content either', () => {
    const state = receiveError('model timed out')
    expect(state).toEqual({ status: 'error', errorMessage: 'model timed out' })
    expect(applyProposal(state)).toBeNull()
  })
})
