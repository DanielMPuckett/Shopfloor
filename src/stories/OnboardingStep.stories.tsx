/**
 * THROWAWAY DESIGN — not for production
 *
 * Ticket: M2-05 — Onboarding: experience-level question (design pass)
 *
 * What this shows:
 *   1. `ExperienceStep` — the question itself: 3 experience levels + a visible Skip.
 *   2. `AddProjectFlowPreview` — where it sits in the add-project flow: as the FIRST
 *      step, before name/worktrees/output, rendered as an inline panel (not a modal).
 *   3. A note-only story illustrating the "already answered" case (nothing to look
 *      at — that's the point: once answered, the question never appears again).
 *
 * Key decisions:
 *   - Placement: BEFORE `ProjectSetupWizard`'s existing 3 steps, as its new step 1
 *     (so the wizard becomes 4 steps total, dots relabelled 1-4). Two things point
 *     here: `docs/DESIGN.md`'s own screens table says "Add project | One step at a
 *     time, starting from the user's experience" — i.e. this was already decided
 *     as a direction, not something I'm introducing — and practically, the wizard's
 *     step-dot progress UI already exists and absorbs a 4th step with zero new
 *     chrome. An "after" placement (a 5th step at the end) would make the question
 *     feel like an afterthought survey tacked onto a flow the user thinks is done;
 *     "during" (interleaved) has no natural seam since the other 3 steps are already
 *     a fixed, ordered set with no dependency on experience level.
 *   - DESIGN.md says no modal/card-grid — inline panel/step UI. The CURRENT
 *     `ProjectSetupWizard` is built on a Radix `Dialog` (centered, overlay-dimmed
 *     modal), which actually conflicts with that rule. I did not fix the existing
 *     wizard chrome (out of scope for M2-05), but I designed the new step itself,
 *     and the flow wrapper below, as an inline panel with NO dim overlay and NO
 *     centered floating card — flagged below as an open question, since the
 *     implementing engineer may want to either (a) keep the step inside the
 *     existing Dialog shell for now (fastest, but keeps the modal debt) or
 *     (b) take this ticket as the trigger to move the whole add-project flow to the
 *     inline pattern DESIGN.md calls for. I'd lean toward (b) given DESIGN.md calls
 *     this flow out by name, but it's a bigger surface than one ticket, so I'm not
 *     deciding it here.
 *   - Wording: three levels, not four. A 4th ("expert"/"power user") would just be
 *     a more extreme phrasing of "build pipelines regularly" — not a meaningfully
 *     different explanation tier, and more choice here only slows the step down,
 *     which fights the "short, skippable" requirement.
 *       - "New to this" — "We'll explain what's happening as you go."
 *       - "Used similar tools before" — "Light explanations — a nudge when it matters."
 *       - "Build pipelines regularly" — "Straight to the point, no hand-holding."
 *     Chose everyday phrasing over jargon ("CI/CD", "DAG", "orchestration") so a
 *     true beginner can self-identify without needing to already know the terms
 *     the question is trying to calibrate for.
 *   - Skip: a plain-text button, same visual weight class as "Back", NOT greyed out
 *     or de-emphasized — DESIGN.md's "needs you" colour is reserved for actual
 *     attention states, so Skip just uses the ghost button style already used for
 *     Back/Cancel elsewhere in this wizard. The line under it ("same as picking
 *     'Used similar tools before'") tells the user what skipping actually commits
 *     them to, so it doesn't feel like a trapdoor to an unknown state.
 *   - Default on skip: "Used similar tools before" (the middle tier). Recommending
 *     this over the extremes: defaulting to "New to this" risks over-explaining to
 *     someone who skipped because they're impatient and experienced; defaulting to
 *     "Build pipelines regularly" risks under-explaining a true beginner who just
 *     wanted to get past the question fastest. Middle is the safer failure mode
 *     either way.
 *
 * Open questions for the implementing engineer:
 *   - Storage scope: per-project or global? The ticket leaves this to
 *     implementation. I'd lean GLOBAL — "how much Shopfloor explains things" reads
 *     as a property of the developer, not of any one project (M2-01's clone/open/
 *     new flow doesn't otherwise ask project-scoped questions about the user). But
 *     per-project is defensible if different projects get worked on by different
 *     people sharing one machine/profile — flagging for your call.
 *   - Modal-vs-inline for the wizard shell (see above) — fix now or defer.
 *   - Re-asking: acceptance criteria just says "not on every project open, only
 *     once" — I've assumed this means once ever (first add-project flow only, in
 *     the global-storage case), not once per added project. If storage ends up
 *     per-project, it's naturally once per project instead.
 *   - Should there be a way to change the answer later (e.g. a Settings row)? Not
 *     in scope for M2-05's acceptance criteria, but M5 (which reads this value)
 *     may want one — flagging so it isn't a surprise.
 *
 * Variants to consider:
 *   - A compact single-line version ("How familiar are you with agent pipelines?"
 *     as a segmented control, no per-option description) — rejected because the
 *     one-line description per level is explicitly requested by the ticket and
 *     does real work (it's the only place the user learns what "explanation level"
 *     even means before M5 exists).
 *   - Asking this on first LAUNCH instead of first ADD-PROJECT — rejected: the
 *     add-project flow already exists as the one guaranteed "setup" moment every
 *     new user passes through once, and tying it to project creation reuses that
 *     moment instead of inventing a second one.
 */

import type { Meta, StoryObj } from '@storybook/react-vite'
import * as React from 'react'

// ---------------------------------------------------------------------------
// Throwaway types + component — mirrors ProjectSetupWizard's conventions
// (ghost/default Button styling, var(--color-*) tokens) but is NOT the real
// implementation. The backend-engineer implements this for real, likely as
// ProjectSetupWizard's new Step 1.
// ---------------------------------------------------------------------------

type ExperienceLevel = 'new' | 'familiar' | 'regular'

const EXPERIENCE_LEVELS: Array<{
  value: ExperienceLevel
  label: string
  description: string
}> = [
  {
    value: 'new',
    label: 'New to this',
    description: "We'll explain what's happening as you go."
  },
  {
    value: 'familiar',
    label: 'Used similar tools before',
    description: 'Light explanations — a nudge when it matters.'
  },
  {
    value: 'regular',
    label: 'Build pipelines regularly',
    description: 'Straight to the point, no hand-holding.'
  }
]

const SKIP_DEFAULT: ExperienceLevel = 'familiar'

function ghostButtonStyle(focused = false): React.CSSProperties {
  return {
    background: 'transparent',
    border: 'none',
    color: 'var(--color-text-muted)',
    fontSize: '0.8125rem',
    fontWeight: 500,
    cursor: 'pointer',
    padding: '0.5rem 0.75rem',
    borderRadius: '0.375rem',
    outline: focused ? '2px solid var(--color-accent)' : 'none',
    outlineOffset: 2
  }
}

interface ExperienceStepProps {
  onSelect: (level: ExperienceLevel) => void
  onSkip: () => void
}

function ExperienceStep({ onSelect, onSkip }: ExperienceStepProps): React.JSX.Element {
  const [selected, setSelected] = React.useState<ExperienceLevel | null>(null)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div>
        <p style={{ fontSize: '0.875rem', fontWeight: 600, margin: 0, color: 'var(--color-text)' }}>
          How familiar are you with agent pipelines?
        </p>
        <p
          style={{
            fontSize: '0.75rem',
            margin: '0.25rem 0 0',
            color: 'var(--color-text-muted)'
          }}
        >
          This just sets how much Shopfloor explains things going forward — you can change
          your mind later.
        </p>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {EXPERIENCE_LEVELS.map((level) => {
          const isSelected = selected === level.value
          return (
            <label
              key={level.value}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.75rem',
                padding: '0.625rem 0.75rem',
                borderRadius: '0.375rem',
                cursor: 'pointer',
                border: `1px solid ${isSelected ? 'var(--color-accent)' : 'var(--color-border)'}`,
                backgroundColor: isSelected ? 'var(--color-accent-subtle)' : 'transparent'
              }}
            >
              <input
                type="radio"
                name="experience-level"
                value={level.value}
                checked={isSelected}
                onChange={() => {
                  setSelected(level.value)
                  onSelect(level.value)
                }}
                style={{ marginTop: 2 }}
              />
              <div>
                <div style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--color-text)' }}>
                  {level.label}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                  {level.description}
                </div>
              </div>
            </label>
          )
        })}
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingTop: '0.25rem',
          borderTop: '1px solid var(--color-border)',
          marginTop: '0.25rem'
        }}
      >
        <button type="button" style={ghostButtonStyle()} onClick={onSkip}>
          Skip
        </button>
        <p style={{ fontSize: '0.6875rem', color: 'var(--color-text-muted)', margin: 0 }}>
          Same as picking &ldquo;Used similar tools before&rdquo;
        </p>
      </div>
    </div>
  )
}

function Panel({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div
      style={{
        width: '100%',
        maxWidth: 420,
        borderRadius: '0.5rem',
        border: '1px solid var(--color-border)',
        backgroundColor: 'var(--color-bg)',
        color: 'var(--color-text)',
        padding: '1.25rem 1.5rem'
      }}
    >
      {children}
    </div>
  )
}

function StageDots({ total, current }: { total: number; current: number }): React.JSX.Element {
  return (
    <div style={{ display: 'flex', gap: '0.375rem', marginBottom: '1rem' }}>
      {Array.from({ length: total }, (_, i) => i + 1).map((s) => (
        <div
          key={s}
          style={{
            height: 4,
            flex: 1,
            borderRadius: 999,
            backgroundColor: s <= current ? 'var(--color-accent)' : 'var(--color-border)'
          }}
        />
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Inline add-project flow preview — demonstrates NO modal/overlay, matching
// DESIGN.md's "inline panel/step" rule. This is the shell I'd propose IF the
// wizard moves off Radix Dialog; it is not a decision I made unilaterally
// for production (see "open questions" above).
// ---------------------------------------------------------------------------

function AddProjectFlowPreview({ startAt = 1 }: { startAt?: 1 | 2 }): React.JSX.Element {
  const [step, setStep] = React.useState<1 | 2>(startAt)
  const [chosen, setChosen] = React.useState<ExperienceLevel | null>(null)

  return (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--color-bg)'
      }}
    >
      <Panel>
        <StageDots total={4} current={step} />
        <p
          style={{
            fontSize: '0.6875rem',
            color: 'var(--color-text-muted)',
            margin: '0 0 0.75rem'
          }}
        >
          Step {step} of 4
        </p>
        {step === 1 && (
          <ExperienceStep
            onSelect={(level) => {
              setChosen(level)
              setStep(2)
            }}
            onSkip={() => {
              setChosen(SKIP_DEFAULT)
              setStep(2)
            }}
          />
        )}
        {step === 2 && (
          <div>
            <p style={{ fontSize: '0.875rem', fontWeight: 600, margin: 0 }}>Project name</p>
            <p style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', margin: '0.5rem 0 0' }}>
              (existing ProjectSetupWizard step 1, renumbered to step 2 — not re-designed here)
            </p>
            {chosen && (
              <p
                style={{
                  fontSize: '0.6875rem',
                  color: 'var(--color-text-muted)',
                  marginTop: '0.75rem'
                }}
              >
                Recorded experience level:{' '}
                <strong style={{ color: 'var(--color-text)' }}>{chosen}</strong>
              </p>
            )}
          </div>
        )}
      </Panel>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

const meta: Meta = {
  // Drawn by hand before the component existed, so Claude must not copy it
  tags: ['!manifest'],
  title: 'Onboarding/ExperienceLevelStep',
  parameters: { layout: 'fullscreen' }
}

export default meta

// ---------------------------------------------------------------------------
// 1. The question, standalone, initial state (nothing selected yet)
// ---------------------------------------------------------------------------

export const Initial: StoryObj = {
  name: 'Question — initial state',
  render: () => (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--color-bg)'
      }}
    >
      <Panel>
        <ExperienceStep onSelect={() => {}} onSkip={() => {}} />
      </Panel>
    </div>
  )
}

export const InitialDark: StoryObj = {
  name: 'Question — initial state (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  render: () => (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--color-bg)'
      }}
    >
      <Panel>
        <ExperienceStep onSelect={() => {}} onSkip={() => {}} />
      </Panel>
    </div>
  )
}

// ---------------------------------------------------------------------------
// 2. A level selected
// ---------------------------------------------------------------------------

function SelectedDemo(): React.JSX.Element {
  return (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--color-bg)'
      }}
    >
      <Panel>
        <ExperienceStep onSelect={() => {}} onSkip={() => {}} />
      </Panel>
    </div>
  )
}

export const WithSelection: StoryObj = {
  name: 'Question — level selected (click one to see the highlight)',
  render: () => <SelectedDemo />
}

// ---------------------------------------------------------------------------
// 3. Placement in the add-project flow — step 1 of 4, inline (no modal)
// ---------------------------------------------------------------------------

export const InFlowStep1: StoryObj = {
  name: 'In flow — step 1 of 4 (experience question first)',
  render: () => <AddProjectFlowPreview startAt={1} />
}

export const InFlowAfterSkip: StoryObj = {
  name: 'In flow — after Skip, advances to step 2 with recorded default',
  render: () => <AddProjectFlowPreview startAt={2} />
}

// ---------------------------------------------------------------------------
// 4. "Already answered" — the correct state is literally nothing to show.
//    This story documents that via an annotation panel rather than faking a
//    skipped step, since there is no visual difference in the flow itself
//    (it just starts at what is now step 1 of 3, i.e. today's "name" step).
// ---------------------------------------------------------------------------

export const AlreadyAnsweredNote: StoryObj = {
  name: 'Already answered — flow starts at "name" step, no re-prompt',
  render: () => (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--color-bg)',
        color: 'var(--color-text)',
        padding: '2rem',
        textAlign: 'center'
      }}
    >
      <div style={{ maxWidth: 420 }}>
        <p style={{ fontSize: '0.875rem', fontWeight: 600 }}>
          Nothing to render here — that&rsquo;s the point.
        </p>
        <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
          Once an experience level is recorded (chosen or skipped-to-default), the next
          add-project flow starts directly at today&rsquo;s step 1 (&ldquo;Project name&rdquo;) — the
          question never reappears. No empty step, no &ldquo;you already answered this&rdquo;
          banner; it simply isn&rsquo;t part of the sequence anymore.
        </p>
      </div>
    </div>
  )
}
