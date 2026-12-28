/**
 * THROWAWAY DESIGN — not for production (ticket M2-10, design pass)
 *
 * What this shows: one editor shell for the library's three freeform-text
 * content kinds — skill, prompt, persona — parameterized by `kind`, plus an
 * approval-gated AI draft/review assistant. Rules already have their own
 * structured authoring flow from M1 (`rule-authoring.ts` + `RuleBadge.tsx`);
 * this ticket is explicitly the *other* three kinds, which are all just
 * "name + content" at the storage layer (`library-service.ts`).
 *
 * Key decisions:
 *
 * 1. One shape, three kinds, not three screens. `library-service.ts` stores
 *    skills/prompts/personas identically (id, kind, name, content, version);
 *    nothing about the editor UI differs by kind except copy. So this is a
 *    single `LibraryItemEditor` component taking a `kind` prop, with a
 *    `KIND_COPY` lookup table supplying the one thing that *should* read as
 *    kind-specific: the content field's label and placeholder helper text.
 *    A skill's placeholder talks about "when an agent should reach for
 *    this"; a persona's talks about voice/tone; a prompt's talks about the
 *    literal text sent to the model. Adding a 4th freeform kind later is a
 *    `KIND_COPY` entry, not a new component.
 *
 * 2. Global vs. local-copy vs. dirty — a non-color cue, per the ticket.
 *    `docs/DESIGN.md`'s palette is exhaustively a *run-state* palette
 *    (waiting/running/done/needs-you/failed) — this isn't a run state, it's
 *    a provenance/edit state, so reusing e.g. "done" teal for "clean" and
 *    "needs-you" amber for "dirty" would make a developer read run-state
 *    meaning into a screen that has no runs. Instead, follow
 *    `RuleBadge.tsx`'s precedent for showing a state distinction without
 *    color: that component uses icon + border *style* (solid/dashed/dotted)
 *    to distinguish rule tiers, reserving color for the one place color
 *    already means something (the pending-gate highlight). This editor does
 *    the same:
 *      - Global item: a Globe icon + "Global library item" label, solid
 *        border.
 *      - Local copy (clean): a Copy icon + "Local copy of <name> · v<N>"
 *        label, DASHED border — same visual grammar `RuleBadge` uses for
 *        "overridable" (a local copy is, structurally, an override-in-
 *        waiting of the global item).
 *      - Local copy (dirty): same Copy icon + label, but the label gains a
 *        small filled dot (●) before it and a "Publish back" button
 *        appears. The dot is a shape/glyph cue, not a new color meaning —
 *        it's colored with the existing `needsYou` amber only because this
 *        app already uses that exact color for "there is an action for you
 *        here" (the pending-override highlight in `RuleBadge`, the
 *        many-into-one callout) — it is not being repurposed as a run-state
 *        color, it's the same "needs you" semantic the app already has
 *        outside run states.
 *    "Publish back" is the only state-changing action here; it calls what
 *    would be `publishLocalCopyBack` and is disabled whenever the copy is
 *    clean (nothing to publish).
 *
 * 3. AI assistant: one instruction box, not separate "draft" vs. "review"
 *    modes. Both produce the exact same shape of result — a proposed
 *    version of the content — so exposing "mode" as a UI toggle would be a
 *    distinction without a difference. If the content field is empty, the
 *    placeholder copy nudges toward "describe what you want drafted"; if
 *    it's non-empty, toward "describe what to change" — but it's the same
 *    text box and the same "Suggest" button either way. The response is
 *    rendered as a plain line-based diff against the current content
 *    (additions / removals), NOT a rich merge UI — this content is
 *    freeform prose, not structured rule JSON, so there's nothing to
 *    present *except* "here's what text would change." Diff add/remove
 *    uses the same `done`/`failed` colors a code-diff reader already
 *    expects (git-style green/red), which is a different, pre-existing
 *    convention from the run-state palette, not a new one.
 *
 *    The approval gate itself: the proposed diff is inert — editing the
 *    real content box does nothing until "Apply suggestion" is clicked
 *    (mirrors M1's rule-override gate: nothing takes effect without an
 *    explicit, separately-labeled action). "Discard" clears the proposal
 *    with no side effect. There is deliberately no partial/line-by-line
 *    apply — accept-all-or-discard-all, consistent with this content being
 *    unstructured prose rather than discrete rule conditions.
 *
 * Open questions for the implementing engineer:
 *   - Should "Apply suggestion" overwrite the content box outright, or
 *     merge non-conflicting lines? This mockup assumes outright overwrite
 *     (simplest, and the developer can always discard/undo) — flag if
 *     product wants smarter merging.
 *   - The real AI call's latency/failure UI isn't explored here beyond a
 *     spinner + inline error line — if it can take a long time, consider
 *     whether it should be cancelable.
 *   - Diff granularity shown here is line-based for readability in a
 *     mockup; real freeform prose edits may want word-level diffing instead
 *     (library's own diff dependency choice, if any, isn't decided here).
 *   - Whether "Publish back" needs its own confirmation step (it changes
 *     the GLOBAL item, affecting every other project's copies) isn't
 *     resolved here — this mockup treats it as a single click, same
 *     one-click weight as every other action on this screen, but it's
 *     arguably more consequential than "Apply suggestion" and may deserve
 *     one.
 *
 * Variants to consider: a dedicated "conflict" state when the global item
 * has moved to a newer version than the local copy's `originVersion` out
 * from under a pending local edit — not designed here; flagged because
 * `library-service.ts`'s `publishLocalCopyBack` always wins by overwriting,
 * so two project copies of one item can silently race today.
 */
import React, { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Globe, Copy, UploadCloud, Sparkles, Loader2, Check, X } from 'lucide-react'

// ---------------------------------------------------------------------------
// docs/DESIGN.md tokens, hardcoded — same rationale as every other recent
// exploration file (ManyIntoOneAssistant.stories.tsx, RuleBadge.tsx's `T`):
// the app's live CSS vars still carry the purple-accent look DESIGN.md
// rejects and haven't been migrated yet.
// ---------------------------------------------------------------------------

const T = {
  ground: '#2b3235',
  floor: '#1e2427',
  side: '#252b2e',
  line: '#414b4f',
  ink: '#e9ece7',
  muted: '#9eabaf',
  waiting: '#6f7c81',
  running: '#5aa9e6',
  done: '#4fb3a9',
  needsYou: '#f2b705',
  failed: '#e4572e',
  font: '"Barlow Semi Condensed", system-ui, sans-serif',
  mono: '"IBM Plex Mono", ui-monospace, monospace'
}

function Frame({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div style={{ background: T.floor, padding: 24, minHeight: '100vh', fontFamily: T.font, color: T.ink }}>
      {children}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Kind-specific copy (decision 1) — everything else about the editor is
// identical across kinds.
// ---------------------------------------------------------------------------

type ItemKind = 'skill' | 'prompt' | 'persona'

const KIND_COPY: Record<ItemKind, { label: string; contentLabel: string; placeholderEmpty: string; placeholderNonEmpty: string }> = {
  skill: {
    label: 'Skill',
    contentLabel: 'What this skill does',
    placeholderEmpty: 'Describe what you want this skill drafted to do, and when an agent should reach for it…',
    placeholderNonEmpty: 'Describe what should change — e.g. "make the trigger conditions more specific"…'
  },
  prompt: {
    label: 'Prompt',
    contentLabel: 'Prompt text',
    placeholderEmpty: 'Describe the prompt you want drafted — what should it ask the model to do?',
    placeholderNonEmpty: 'Describe what should change — e.g. "tighten this, it\'s too verbose"…'
  },
  persona: {
    label: 'Persona',
    contentLabel: 'Voice & tone',
    placeholderEmpty: 'Describe the voice/tone you want drafted — formal? terse? encouraging?',
    placeholderNonEmpty: 'Describe what should change — e.g. "make this sound less formal"…'
  }
}

// ---------------------------------------------------------------------------
// Origin state (decision 2) — icon + border style + label, color reserved
// for the pre-existing "needs you" semantic on the dirty dot/button only.
// ---------------------------------------------------------------------------

type Origin =
  | { kind: 'global' }
  | { kind: 'local'; originName: string; originVersion: number; dirty: boolean }

function OriginBadge({ origin, onPublishBack, publishing }: {
  origin: Origin
  onPublishBack: () => void
  publishing: boolean
}): React.JSX.Element {
  if (origin.kind === 'global') {
    return (
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '3px 10px',
          border: `1px solid ${T.line}`,
          background: T.side,
          fontSize: 12,
          color: T.muted
        }}
      >
        <Globe size={12} />
        <span>Global library item</span>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '3px 10px',
          border: `1px dashed ${T.muted}`,
          background: 'transparent',
          fontSize: 12,
          color: T.ink
        }}
      >
        <Copy size={12} />
        {origin.dirty && (
          <span
            aria-hidden
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: T.needsYou,
              display: 'inline-block'
            }}
          />
        )}
        <span>
          Local copy of &ldquo;{origin.originName}&rdquo; &middot; v{origin.originVersion}
          {origin.dirty ? ' · edited' : ''}
        </span>
      </div>
      {origin.dirty && (
        <button
          type="button"
          onClick={onPublishBack}
          disabled={publishing}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            background: 'transparent',
            border: `1px solid ${T.needsYou}`,
            color: T.needsYou,
            padding: '4px 10px',
            fontFamily: T.font,
            fontSize: 12,
            cursor: publishing ? 'wait' : 'pointer'
          }}
        >
          {publishing ? <Loader2 size={12} className="spin" /> : <UploadCloud size={12} />}
          Publish back to global
        </button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Line-based diff rendering (decision 3) — hardcoded per-story rather than
// a real diff algorithm; this is a mockup of the *presentation*, not the
// diffing logic.
// ---------------------------------------------------------------------------

type DiffLine = { type: 'same' | 'add' | 'remove'; text: string }

function DiffView({ lines }: { lines: DiffLine[] }): React.JSX.Element {
  return (
    <div
      style={{
        fontFamily: T.mono,
        fontSize: 12,
        lineHeight: 1.6,
        background: T.floor,
        border: `1px solid ${T.line}`,
        padding: '8px 10px',
        whiteSpace: 'pre-wrap'
      }}
    >
      {lines.map((line, i) => (
        <div
          key={i}
          style={{
            color: line.type === 'add' ? T.done : line.type === 'remove' ? T.failed : T.ink,
            textDecoration: line.type === 'remove' ? 'line-through' : undefined,
            opacity: line.type === 'remove' ? 0.75 : 1
          }}
        >
          <span style={{ color: T.muted, userSelect: 'none' }}>
            {line.type === 'add' ? '+ ' : line.type === 'remove' ? '- ' : '  '}
          </span>
          {line.text}
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Assistant panel (decision 3) — one instruction box, request → proposal →
// apply/discard. Inert until "Apply suggestion" is clicked.
// ---------------------------------------------------------------------------

type AssistantStatus = 'idle' | 'loading' | 'proposed' | 'error'

function AssistantPanel({
  kind,
  hasContent,
  status,
  proposedDiff,
  errorMessage,
  onRequest,
  onApply,
  onDiscard
}: {
  kind: ItemKind
  hasContent: boolean
  status: AssistantStatus
  proposedDiff: DiffLine[]
  errorMessage?: string
  onRequest: (instruction: string) => void
  onApply: () => void
  onDiscard: () => void
}): React.JSX.Element {
  const [instruction, setInstruction] = useState('')
  const copy = KIND_COPY[kind]

  return (
    <div style={{ borderTop: `1px solid ${T.line}`, paddingTop: 14, marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8, color: T.ink, fontSize: 13 }}>
        <Sparkles size={13} />
        <span>Writing assistant</span>
      </div>

      {status !== 'proposed' && (
        <>
          <textarea
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder={hasContent ? copy.placeholderNonEmpty : copy.placeholderEmpty}
            rows={2}
            disabled={status === 'loading'}
            style={{
              width: '100%',
              background: T.floor,
              border: `1px solid ${T.line}`,
              color: T.ink,
              fontFamily: T.font,
              fontSize: 12,
              padding: 6,
              resize: 'vertical'
            }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
            <button
              type="button"
              disabled={status === 'loading' || instruction.trim() === ''}
              onClick={() => onRequest(instruction.trim())}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                background: T.running,
                border: 'none',
                color: T.floor,
                padding: '5px 12px',
                fontFamily: T.font,
                fontWeight: 600,
                fontSize: 12,
                cursor: status === 'loading' ? 'wait' : 'pointer',
                opacity: instruction.trim() === '' ? 0.6 : 1
              }}
            >
              {status === 'loading' ? <Loader2 size={12} className="spin" /> : <Sparkles size={12} />}
              {hasContent ? 'Suggest a revision' : 'Draft a suggestion'}
            </button>
            {status === 'loading' && <span style={{ color: T.muted, fontSize: 12 }}>Thinking…</span>}
          </div>
          {status === 'error' && (
            <div style={{ color: T.failed, fontSize: 12, marginTop: 6 }}>
              {errorMessage ?? 'Could not get a suggestion.'}
            </div>
          )}
        </>
      )}

      {status === 'proposed' && (
        <div>
          <div style={{ color: T.muted, fontSize: 12, marginBottom: 6 }}>
            Proposed change — nothing is saved until you apply it.
          </div>
          <DiffView lines={proposedDiff} />
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button
              type="button"
              onClick={onApply}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                background: T.done,
                border: 'none',
                color: T.floor,
                padding: '5px 12px',
                fontFamily: T.font,
                fontWeight: 600,
                fontSize: 12,
                cursor: 'pointer'
              }}
            >
              <Check size={12} />
              Apply suggestion
            </button>
            <button
              type="button"
              onClick={onDiscard}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                background: 'transparent',
                border: `1px solid ${T.muted}`,
                color: T.muted,
                padding: '5px 12px',
                fontFamily: T.font,
                fontSize: 12,
                cursor: 'pointer'
              }}
            >
              <X size={12} />
              Discard
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// The editor shell itself (decision 1)
// ---------------------------------------------------------------------------

function LibraryItemEditor({
  kind,
  initialName,
  initialContent,
  origin,
  diffDemo
}: {
  kind: ItemKind
  initialName: string
  initialContent: string
  origin: Origin
  /** Canned diff + proposal text for the demo — a real implementation would compute this from the assistant's response. */
  diffDemo?: { proposedContent: string; diff: DiffLine[] }
}): React.JSX.Element {
  const [name, setName] = useState(initialName)
  const [content, setContent] = useState(initialContent)
  const [currentOrigin, setCurrentOrigin] = useState(origin)
  const [publishing, setPublishing] = useState(false)
  const [assistantStatus, setAssistantStatus] = useState<AssistantStatus>('idle')
  const copy = KIND_COPY[kind]

  function requestSuggestion(_instruction: string): void {
    setAssistantStatus('loading')
    window.setTimeout(() => setAssistantStatus('proposed'), 700)
  }

  function applySuggestion(): void {
    if (diffDemo) setContent(diffDemo.proposedContent)
    setAssistantStatus('idle')
  }

  function discardSuggestion(): void {
    setAssistantStatus('idle')
  }

  function publishBack(): void {
    setPublishing(true)
    window.setTimeout(() => {
      if (currentOrigin.kind === 'local') {
        setCurrentOrigin({ ...currentOrigin, originVersion: currentOrigin.originVersion + 1, dirty: false })
      }
      setPublishing(false)
    }, 600)
  }

  return (
    <div style={{ maxWidth: 640 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 1, color: T.muted }}>{copy.label}</div>
        <OriginBadge origin={currentOrigin} onPublishBack={publishBack} publishing={publishing} />
      </div>

      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={`${copy.label} name`}
        style={{
          width: '100%',
          background: 'transparent',
          border: 'none',
          borderBottom: `1px solid ${T.line}`,
          color: T.ink,
          fontFamily: T.font,
          fontSize: 20,
          fontWeight: 600,
          padding: '4px 0',
          marginBottom: 12
        }}
      />

      <label style={{ display: 'block', fontSize: 11, color: T.muted, marginBottom: 4 }}>{copy.contentLabel}</label>
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        rows={8}
        style={{
          width: '100%',
          background: T.floor,
          border: `1px solid ${T.line}`,
          color: T.ink,
          fontFamily: T.font,
          fontSize: 13,
          padding: 10,
          resize: 'vertical'
        }}
      />

      <AssistantPanel
        kind={kind}
        hasContent={content.trim() !== ''}
        status={assistantStatus}
        proposedDiff={diffDemo?.diff ?? []}
        onRequest={requestSuggestion}
        onApply={applySuggestion}
        onDiscard={discardSuggestion}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------

const meta: Meta = {
  title: 'Library/Item editor (M2-10 exploration)',
  // An early exploration with its own colours. Hidden from the component list Claude reads.
  tags: ['!manifest'],
  parameters: { layout: 'fullscreen' }
}
export default meta
type Story = StoryObj

const SKILL_DIFF: DiffLine[] = [
  { type: 'same', text: 'Use this skill when the developer asks to review a pull request.' },
  { type: 'remove', text: 'Check the diff for obvious bugs.' },
  { type: 'add', text: 'Check the diff for correctness bugs, then flag any broken project conventions from CLAUDE.md.' },
  { type: 'add', text: 'Keep findings to the ones that matter — skip nits unless asked.' }
]

// 1. One shape, three kinds — same layout, different kind-specific copy only.
export const SkillGlobalClean: Story = {
  name: '1a. Skill — global item',
  render: () => (
    <Frame>
      <LibraryItemEditor
        kind="skill"
        initialName="PR Review"
        initialContent="Use this skill when the developer asks to review a pull request.\nCheck the diff for obvious bugs."
        origin={{ kind: 'global' }}
      />
    </Frame>
  )
}

export const PromptGlobalClean: Story = {
  name: '1b. Prompt — global item (same shell, prompt-specific helper copy)',
  render: () => (
    <Frame>
      <LibraryItemEditor
        kind="prompt"
        initialName="Summarize ticket"
        initialContent="Summarize the linked ticket in two sentences, plain language, no jargon."
        origin={{ kind: 'global' }}
      />
    </Frame>
  )
}

export const PersonaGlobalClean: Story = {
  name: '1c. Persona — global item (same shell, persona-specific helper copy)',
  render: () => (
    <Frame>
      <LibraryItemEditor
        kind="persona"
        initialName="Encouraging reviewer"
        initialContent="Direct but warm. Lead with what's working before what to fix. Never sarcastic."
        origin={{ kind: 'global' }}
      />
    </Frame>
  )
}

// 2. Global vs. local-copy vs. dirty (decision 2)
export const LocalCopyClean: Story = {
  name: '2a. Local copy — clean (dashed border, no dot, no publish button)',
  render: () => (
    <Frame>
      <LibraryItemEditor
        kind="skill"
        initialName="PR Review"
        initialContent="Use this skill when the developer asks to review a pull request.\nCheck the diff for obvious bugs."
        origin={{ kind: 'local', originName: 'PR Review', originVersion: 3, dirty: false }}
      />
    </Frame>
  )
}

export const LocalCopyDirty: Story = {
  name: '2b. Local copy — dirty (amber dot + "edited" + Publish back button appears)',
  render: () => (
    <Frame>
      <LibraryItemEditor
        kind="skill"
        initialName="PR Review"
        initialContent="Use this skill when the developer asks to review a pull request.\nCheck the diff for correctness bugs, project-specific."
        origin={{ kind: 'local', originName: 'PR Review', originVersion: 3, dirty: true }}
      />
      <div style={{ color: T.muted, fontSize: 12, marginTop: 14, maxWidth: 520 }}>
        Click &quot;Publish back to global&quot; — it bumps the global item&apos;s version and clears the dirty
        state in place (same demo delay as the assistant, to show the in-flight state).
      </div>
    </Frame>
  )
}

// 3. AI assistant flow (decision 3): idle → loading → proposed → apply/discard
export const AssistantIdle: Story = {
  name: '3a. Assistant — idle, empty content (placeholder nudges toward "draft")',
  render: () => (
    <Frame>
      <LibraryItemEditor kind="persona" initialName="" initialContent="" origin={{ kind: 'global' }} />
    </Frame>
  )
}

export const AssistantProposedDiff: Story = {
  name: '3b. Assistant — proposed diff, inert until Apply (approval gate)',
  render: () => (
    <Frame>
      <LibraryItemEditor
        kind="skill"
        initialName="PR Review"
        initialContent="Use this skill when the developer asks to review a pull request.\nCheck the diff for obvious bugs."
        origin={{ kind: 'global' }}
        diffDemo={{
          proposedContent:
            "Use this skill when the developer asks to review a pull request.\nCheck the diff for correctness bugs, then flag any broken project conventions from CLAUDE.md.\nKeep findings to the ones that matter — skip nits unless asked.",
          diff: SKILL_DIFF
        }}
      />
      <div style={{ color: T.muted, fontSize: 12, marginTop: 14, maxWidth: 520 }}>
        Type anything into the instruction box and click &quot;Suggest a revision&quot; to see the loading state,
        then the proposed diff above. The real content textarea is untouched until &quot;Apply suggestion&quot; is
        clicked — &quot;Discard&quot; clears the proposal with no effect on the saved content, mirroring M1&apos;s
        rule-override approval gate.
      </div>
    </Frame>
  )
}

export const AssistantError: Story = {
  name: '3c. Assistant — error state (request failed, content untouched)',
  render: () => (
    <Frame>
      <LibraryItemEditor
        kind="prompt"
        initialName="Summarize ticket"
        initialContent="Summarize the linked ticket."
        origin={{ kind: 'global' }}
      />
      <div style={{ color: T.muted, fontSize: 12, marginTop: 14, maxWidth: 520 }}>
        Not wired to an interactive failing request in this mockup (see AssistantPanel&apos;s `status === 'error'`
        branch for the rendered copy) — included to confirm the layout: an inline failed-colored line under the
        instruction box, content field and Suggest button untouched so the developer can just retry.
      </div>
    </Frame>
  )
}
