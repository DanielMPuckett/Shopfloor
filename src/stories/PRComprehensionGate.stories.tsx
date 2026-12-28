/**
 * THROWAWAY DESIGN — not for production
 *
 * Ticket: M3-09 (design pass) — PR comprehension gate.
 *
 * What this shows: the PR approval flow at the "Full" explanation level
 * (experienceLevel === 'new', see ProjectSetupWizard.tsx's EXPERIENCE_LEVELS
 * — "We'll explain what's happening as you go" is what the ticket calls
 * "Full"). Approving a PR at this level requires answering a short
 * comprehension question about the diff first; a wrong answer actually
 * blocks the approve call from firing. At 'familiar' / 'regular' levels,
 * approval is the plain M3-04 flow — this file's `Baseline` story is what
 * that looks like, included only so the two can be compared side by side.
 *
 * Key decisions:
 * - No modal (per docs/DESIGN.md's no-modal rule, and the "no cards/boxed
 *   containers" rule). The question renders inline, in the same panel as
 *   the diff, directly above the Approve / Request changes row — the same
 *   vertical position the Approve button normally sits in. It pushes the
 *   button row down rather than overlaying anything.
 * - The question is framed as a gate the Approve button itself is behind,
 *   not a separate step: Approve is visually present but disabled
 *   (opacity, no pointer events, no color) until a correct answer is given.
 *   There is deliberately no way to skip it by clicking Approve anyway.
 * - Wrong answer = a real block, not a dismissible warning: the question
 *   region gets a persistent `--color-error` left rule and restates "This
 *   needs another look before you can approve." No "x" to dismiss, no
 *   toast. The only ways out are answering again or abandoning the
 *   approval (closing the PR panel / picking a different PR) — there's no
 *   "approve anyway" escape hatch, since the acceptance criteria say wrong
 *   answers block approval, full stop.
 * - Generation is modeled as an async step (per pipeline-generator.ts /
 *   content-assistant.ts's `providerRegistry` pattern — never throws,
 *   returns `{ ok, message }`): clicking Approve at the Full level first
 *   shows a small inline loading row ("Preparing a question about this
 *   diff…") in the exact spot the question will occupy, then the question
 *   replaces it. If generation fails (no provider configured, call
 *   throws), this throwaway treats that as equivalent to a wrong answer —
 *   approval stays blocked rather than silently skipping the gate — see
 *   Open questions below.
 * - Retrying after a wrong answer re-asks the *same* question rather than
 *   regenerating a new one, to keep this prototype simple. Flagged as an
 *   open question for the implementing engineer.
 *
 * Open questions:
 * - Should a failed generation (no provider configured) silently fall back
 *   to the plain approve flow instead of hard-blocking? This prototype
 *   hard-blocks (treats "couldn't generate a question" the same as "wrong
 *   answer") on the theory that at the Full level, approving without any
 *   check at all is worse than being stuck — but that's a product call,
 *   not a design one.
 * - Should a wrong answer regenerate a fresh question on retry (to stop
 *   someone from just pattern-matching the right answer after a miss), or
 *   re-ask the same one? Backend-engineer's call once the generation step
 *   exists for real.
 * - Exact question format (multiple choice vs. free text) is left open —
 *   this prototype uses multiple choice since it's unambiguous to grade
 *   client-side, but a free-text "explain what this diff does" question
 *   graded by the model is equally plausible given the content-assistant
 *   pattern. Flagging rather than deciding, since grading approach is a
 *   backend concern.
 *
 * Variants to consider:
 * - A "why am I being asked this" affordance (tooltip/small text) tying it
 *   back to the Full explanation level setting, so it doesn't feel
 *   arbitrary. Left out here to keep the prototype focused — DESIGN.md
 *   also says "no helper text explaining the interface," so this may not
 *   be wanted at all; worth a quick check with the developer.
 */

import type { Meta, StoryObj } from '@storybook/react-vite'
import * as React from 'react'

// ---------------------------------------------------------------------------
// Sample data — a small fake diff, enough to anchor a comprehension question
// ---------------------------------------------------------------------------

const SAMPLE_PR = {
  number: 142,
  title: 'Add rate limiting to the webhook ingest endpoint',
  branch: 'fix/webhook-rate-limit',
  files: [
    { path: 'src/server/webhooks/ingest.ts', additions: 18, deletions: 3 },
    { path: 'src/server/webhooks/rate-limiter.ts', additions: 42, deletions: 0 },
    { path: 'src/server/__tests__/rate-limiter.test.ts', additions: 61, deletions: 0 }
  ]
}

const SAMPLE_QUESTION = {
  prompt: 'What happens when a client exceeds the webhook rate limit in this diff?',
  choices: [
    { id: 'a', text: 'The request is queued and retried automatically after a delay.' },
    { id: 'b', text: 'The request is rejected with a 429 and the client must retry itself.' },
    { id: 'c', text: 'The webhook endpoint is disabled for that client until manually re-enabled.' }
  ],
  correctId: 'b'
}

// ---------------------------------------------------------------------------
// Shared visual pieces
// ---------------------------------------------------------------------------

function DiffSummary(): React.JSX.Element {
  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          padding: '12px 0',
          borderBottom: '1px solid var(--color-border, #414b4f)'
        }}
      >
        <div>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--color-text, #e9ece7)' }}>
            #{SAMPLE_PR.number} — {SAMPLE_PR.title}
          </div>
          <div
            style={{
              fontSize: 12,
              color: 'var(--color-text-faint, #9eabaf)',
              fontFamily: 'var(--font-mono, monospace)',
              marginTop: 2
            }}
          >
            {SAMPLE_PR.branch}
          </div>
        </div>
      </div>

      {SAMPLE_PR.files.map((f) => (
        <div
          key={f.path}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 0',
            borderBottom: '1px solid var(--color-border, #414b4f)',
            fontSize: 12.5,
            fontFamily: 'var(--font-mono, monospace)'
          }}
        >
          <span style={{ color: 'var(--color-text-muted, #9eabaf)' }}>{f.path}</span>
          <span>
            <span style={{ color: 'var(--color-success, #4fb3a9)' }}>+{f.additions}</span>{' '}
            <span style={{ color: 'var(--color-error, #e4572e)' }}>-{f.deletions}</span>
          </span>
        </div>
      ))}
    </div>
  )
}

function ApproveRow({
  approveDisabled,
  approveLabel = 'Approve',
  onApprove
}: {
  approveDisabled: boolean
  approveLabel?: string
  onApprove: () => void
}): React.JSX.Element {
  return (
    <div style={{ display: 'flex', gap: 10, paddingTop: 14 }}>
      <button
        type="button"
        onClick={onApprove}
        disabled={approveDisabled}
        style={{
          padding: '7px 16px',
          fontSize: 13,
          fontWeight: 600,
          borderRadius: 'var(--radius-md, 4px)',
          border: 'none',
          cursor: approveDisabled ? 'not-allowed' : 'pointer',
          background: approveDisabled ? 'var(--color-border, #414b4f)' : 'var(--color-success, #4fb3a9)',
          color: approveDisabled ? 'var(--color-text-faint, #9eabaf)' : '#17211f',
          opacity: approveDisabled ? 0.6 : 1
        }}
      >
        {approveLabel}
      </button>
      <button
        type="button"
        style={{
          padding: '7px 16px',
          fontSize: 13,
          fontWeight: 600,
          borderRadius: 'var(--radius-md, 4px)',
          border: '1px solid var(--color-border, #414b4f)',
          background: 'transparent',
          color: 'var(--color-text-muted, #9eabaf)',
          cursor: 'pointer'
        }}
      >
        Request changes
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// The gate itself — inline, not a modal
// ---------------------------------------------------------------------------

type GateStage = 'none' | 'generating' | 'asking' | 'wrong' | 'correct'

function ComprehensionGate({ stage, onSubmitAnswer }: { stage: GateStage; onSubmitAnswer: (choiceId: string) => void }): React.JSX.Element | null {
  const [selected, setSelected] = React.useState<string | null>(null)

  if (stage === 'none') return null

  if (stage === 'generating') {
    return (
      <div style={{ padding: '14px 0', borderBottom: '1px solid var(--color-border, #414b4f)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--color-text-faint, #9eabaf)' }}>
          <span
            aria-hidden
            style={{
              width: 10,
              height: 10,
              borderRadius: '50%',
              border: '2px solid var(--color-border, #414b4f)',
              borderTopColor: 'var(--color-accent, #5aa9e6)',
              display: 'inline-block',
              animation: 'spin 0.8s linear infinite'
            }}
          />
          Preparing a question about this diff…
          <style>{'@keyframes spin { to { transform: rotate(360deg); } }'}</style>
        </div>
      </div>
    )
  }

  const isWrong = stage === 'wrong'
  const isCorrect = stage === 'correct'

  return (
    <div
      style={{
        padding: '14px 0',
        borderBottom: '1px solid var(--color-border, #414b4f)',
        borderLeft: isWrong ? '3px solid var(--color-error, #e4572e)' : '3px solid transparent',
        paddingLeft: isWrong ? 12 : 0
      }}
    >
      <div
        style={{
          fontSize: 10.5,
          fontWeight: 700,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: isWrong ? 'var(--color-error, #e4572e)' : 'var(--color-text-faint, #9eabaf)',
          marginBottom: 8
        }}
      >
        {isWrong ? 'Not quite — try again' : 'Quick check before you approve'}
      </div>

      <div style={{ fontSize: 13.5, color: 'var(--color-text, #e9ece7)', marginBottom: 10 }}>{SAMPLE_QUESTION.prompt}</div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {SAMPLE_QUESTION.choices.map((c) => {
          const isSelected = selected === c.id
          const showAsWrong = isWrong && isSelected
          return (
            <label
              key={c.id}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                fontSize: 12.5,
                padding: '6px 8px',
                borderRadius: 'var(--radius-md, 4px)',
                cursor: isCorrect ? 'default' : 'pointer',
                background: showAsWrong
                  ? 'color-mix(in srgb, var(--color-error, #e4572e) 14%, transparent)'
                  : isSelected
                    ? 'color-mix(in srgb, var(--color-accent, #5aa9e6) 12%, transparent)'
                    : 'transparent',
                color: showAsWrong ? 'var(--color-error, #e4572e)' : 'var(--color-text-muted, #9eabaf)'
              }}
            >
              <input
                type="radio"
                name="comprehension-answer"
                checked={isSelected}
                disabled={isCorrect}
                onChange={() => setSelected(c.id)}
                style={{ marginTop: 2 }}
              />
              {c.text}
            </label>
          )
        })}
      </div>

      {isWrong && (
        <div style={{ fontSize: 12, color: 'var(--color-error, #e4572e)', marginTop: 10 }}>
          That's not what this diff does. Approval stays blocked until you pick the right answer — review the diff
          above and try again.
        </div>
      )}

      {isCorrect && (
        <div style={{ fontSize: 12, color: 'var(--color-success, #4fb3a9)', marginTop: 10 }}>
          Correct — Approve is unlocked.
        </div>
      )}

      {!isCorrect && (
        <button
          type="button"
          disabled={!selected}
          onClick={() => selected && onSubmitAnswer(selected)}
          style={{
            marginTop: 10,
            padding: '5px 14px',
            fontSize: 12,
            fontWeight: 600,
            borderRadius: 'var(--radius-md, 4px)',
            border: '1px solid var(--color-accent, #5aa9e6)',
            background: 'transparent',
            color: selected ? 'var(--color-accent, #5aa9e6)' : 'var(--color-text-faint, #9eabaf)',
            cursor: selected ? 'pointer' : 'not-allowed',
            opacity: selected ? 1 : 0.6
          }}
        >
          Submit answer
        </button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// The full panel — wires the gate stage to the Approve button's disabled state
// ---------------------------------------------------------------------------

function PRApprovalPanel({ initialStage, plain }: { initialStage: GateStage; plain?: boolean }): React.JSX.Element {
  const [stage, setStage] = React.useState<GateStage>(initialStage)

  function handleApproveClick(): void {
    if (plain) return // baseline flow — nothing to gate
    if (stage === 'none') setStage('generating')
  }

  function handleSubmitAnswer(choiceId: string): void {
    setStage(choiceId === SAMPLE_QUESTION.correctId ? 'correct' : 'wrong')
  }

  // Approve is live immediately in the plain flow, live before the gate has started (clicking
  // it is what kicks generation off) and once the gate says 'correct' — disabled while a
  // question is being generated, is being asked, or was just answered wrong.
  const approveDisabled = !plain && (stage === 'generating' || stage === 'asking' || stage === 'wrong')

  return (
    <div
      style={{
        maxWidth: 560,
        padding: 20,
        background: 'var(--color-bg, #1e2427)',
        fontFamily: 'var(--font-sans, "Barlow Semi Condensed", sans-serif)'
      }}
    >
      <DiffSummary />
      {!plain && <ComprehensionGate stage={stage} onSubmitAnswer={handleSubmitAnswer} />}
      <ApproveRow approveDisabled={approveDisabled} onApprove={handleApproveClick} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------

const meta: Meta<typeof PRApprovalPanel> = {
  title: 'Designs/M3-09 PR Comprehension Gate',
  // An early exploration with its own colours. Hidden from the component list Claude reads.
  tags: ['!manifest'],
  component: PRApprovalPanel
}
export default meta

type Story = StoryObj<typeof PRApprovalPanel>

/** Non-'Full' explanation levels (familiar / regular): identical to M3-04's plain approve, no question UI at all. */
export const Baseline: Story = {
  args: { initialStage: 'none', plain: true }
}

/** 'Full' level, before Approve is clicked: button present, nothing gated yet. */
export const FullLevelBeforeApproveClicked: Story = {
  args: { initialStage: 'none' }
}

/** 'Full' level, question generating — async step, inline loading row where the question will appear. */
export const GeneratingQuestion: Story = {
  args: { initialStage: 'generating' }
}

/** 'Full' level, question shown inline above Approve/Request changes; Approve disabled until answered correctly. */
export const AskingQuestion: Story = {
  args: { initialStage: 'asking' }
}

/** 'Full' level, wrong answer submitted — persistent block treatment, not a dismissible warning. Approve stays disabled. */
export const WrongAnswerBlocksApproval: Story = {
  args: { initialStage: 'wrong' }
}

/** 'Full' level, correct answer — gate clears, Approve becomes live. */
export const CorrectAnswerUnlocksApproval: Story = {
  args: { initialStage: 'correct' }
}
