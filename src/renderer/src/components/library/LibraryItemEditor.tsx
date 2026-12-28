// M2-10: production implementation of the approved throwaway design in
// `src/stories/LibraryItemEditor.stories.tsx` — one editor shell for
// skill/prompt/persona library items, parameterized by `kind`, plus an
// approval-gated AI writing assistant. Rules keep their own M1 structured
// authoring flow; this is explicitly the other three freeform-text kinds.
//
// Shell/icon/border/dot treatment and the diff/apply/discard flow are copied
// from the story file as specified in the M2-10 handoff — see that file's
// header comment for the full design rationale (global vs. local-copy vs.
// dirty cue, why color is reserved for the "needs you" amber dot only, why
// the assistant has one instruction box rather than draft/review modes).
//
// Two target shapes, matching what `library-service.ts` + the M2-03 IPC
// actually support today:
//   - `{ source: 'create' }` — authoring a brand-new global library item.
//     There is no `library:update-item` channel (global items are only ever
//     created, or updated indirectly via `publishLocalCopyBack` from a local
//     copy) — so an existing global item with no local copy in this project
//     is not reachable in an editable form here. That's a pre-existing gap
//     in M2-02/M2-03's surface, not something this ticket adds; flagged in
//     the implementation summary, not worked around by inventing a new
//     update path (out of this ticket's scope).
//   - `{ source: 'local' }` — editing a project's local copy. Content is
//     editable and saved via `library:update-local-copy`; "Publish back to
//     global" appears only when the copy is dirty and uses
//     `library:publish-local-copy-back` (now concurrency-checked).
import * as React from 'react'
import { Globe, Copy as CopyIcon, UploadCloud, Sparkles, Loader2, Check, X } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { toast } from '@components/ui/Toast'
import { T } from '@components/pipeline/graph/tokens'
import type { LibraryItemKind, LocalLibraryCopy } from '@shared/ipc-types'
import {
  INITIAL_ASSISTANT_STATE,
  startRequest,
  receiveProposal,
  receiveError,
  discardProposal,
  applyProposal,
  type AssistantState
} from './assistantGate'
import type { DiffLine } from './lineDiff'

// Only the three kinds this editor handles — rules have their own flow,
// tools aren't part of M2-10's scope.
export type FreeformItemKind = Extract<LibraryItemKind, 'skill' | 'prompt' | 'persona'>

export type LibraryEditorTarget =
  | { source: 'create'; kind: FreeformItemKind }
  | { source: 'local'; kind: FreeformItemKind; projectPath: string; copyId: string }
  // Read-only: there is no `library:update-item` channel for a global item
  // (only `library:create-item` and the indirect `publishLocalCopyBack`
  // path from a local copy) — see the file header comment. The assistant
  // can still draft a preview here, but there's nowhere to save it from
  // this mode.
  | { source: 'global'; kind: FreeformItemKind; itemId: string }

const KIND_COPY: Record<
  FreeformItemKind,
  { label: string; contentLabel: string; placeholderEmpty: string; placeholderNonEmpty: string }
> = {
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

type Origin =
  | { kind: 'global' }
  | { kind: 'local'; originName: string; originVersion: number; dirty: boolean }

function OriginBadge({
  origin,
  onPublishBack,
  publishing
}: {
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
          fontSize: 'var(--text-xs)',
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
          fontSize: 'var(--text-xs)',
          color: T.ink
        }}
      >
        <CopyIcon size={12} />
        {origin.dirty && (
          <span
            aria-hidden
            style={{ width: 6, height: 6, borderRadius: '50%', background: T.needsYou, display: 'inline-block' }}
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
            fontSize: 'var(--text-xs)',
            cursor: publishing ? 'wait' : 'pointer'
          }}
        >
          {publishing ? <Loader2 size={12} className="animate-spin" /> : <UploadCloud size={12} />}
          Publish back to global
        </button>
      )}
    </div>
  )
}

function DiffView({ lines }: { lines: DiffLine[] }): React.JSX.Element {
  return (
    <div
      style={{
        fontFamily: T.mono,
        fontSize: 'var(--text-xs)',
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

function AssistantPanel({
  kind,
  hasContent,
  state,
  onRequest,
  onApply,
  onDiscard
}: {
  kind: FreeformItemKind
  hasContent: boolean
  state: AssistantState
  onRequest: (instruction: string) => void
  onApply: () => void
  onDiscard: () => void
}): React.JSX.Element {
  const [instruction, setInstruction] = React.useState('')
  const copy = KIND_COPY[kind]

  return (
    <div style={{ borderTop: `1px solid ${T.line}`, paddingTop: 14, marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8, color: T.ink, fontSize: 'var(--text-sm)' }}>
        <Sparkles size={13} />
        <span>Writing assistant</span>
      </div>

      {state.status !== 'proposed' && (
        <>
          <textarea
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder={hasContent ? copy.placeholderNonEmpty : copy.placeholderEmpty}
            rows={2}
            disabled={state.status === 'loading'}
            style={{
              width: '100%',
              background: T.floor,
              border: `1px solid ${T.line}`,
              color: T.ink,
              fontFamily: T.font,
              fontSize: 'var(--text-xs)',
              padding: 6,
              resize: 'vertical'
            }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
            <button
              type="button"
              disabled={state.status === 'loading' || instruction.trim() === ''}
              onClick={() => {
                const text = instruction.trim()
                onRequest(text)
              }}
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
                fontSize: 'var(--text-xs)',
                cursor: state.status === 'loading' ? 'wait' : 'pointer',
                opacity: instruction.trim() === '' ? 0.6 : 1
              }}
            >
              {state.status === 'loading' ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
              {hasContent ? 'Suggest a revision' : 'Draft a suggestion'}
            </button>
            {state.status === 'loading' && <span style={{ color: T.muted, fontSize: 'var(--text-xs)' }}>Thinking…</span>}
          </div>
          {state.status === 'error' && (
            <div style={{ color: T.failed, fontSize: 'var(--text-xs)', marginTop: 6 }}>
              {state.errorMessage ?? 'Could not get a suggestion.'}
            </div>
          )}
        </>
      )}

      {state.status === 'proposed' && (
        <div>
          <div style={{ color: T.muted, fontSize: 'var(--text-xs)', marginBottom: 6 }}>
            Proposed change — nothing is saved until you apply it.
          </div>
          <DiffView lines={state.diff ?? []} />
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
                fontSize: 'var(--text-xs)',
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
                fontSize: 'var(--text-xs)',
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

export function LibraryItemEditor({
  target,
  onClose,
  onSaved
}: {
  target: LibraryEditorTarget
  onClose: () => void
  onSaved?: () => void
}): React.JSX.Element {
  const copy = KIND_COPY[target.kind]
  const [loading, setLoading] = React.useState(target.source !== 'create')
  const [name, setName] = React.useState('')
  const [content, setContent] = React.useState('')
  const [localCopy, setLocalCopy] = React.useState<LocalLibraryCopy | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [publishing, setPublishing] = React.useState(false)
  const [assistantState, setAssistantState] = React.useState<AssistantState>(INITIAL_ASSISTANT_STATE)

  React.useEffect(() => {
    if (target.source === 'create') return
    let cancelled = false
    setLoading(true)

    const load =
      target.source === 'local'
        ? window.shopfloor.library.getLocalCopy(target.projectPath, target.copyId).then((copyResult) => {
            if (cancelled) return
            if (!copyResult) {
              toast.error('Local copy not found — it may have been deleted.')
              onClose()
              return
            }
            setLocalCopy(copyResult)
            setName(copyResult.name)
            setContent(copyResult.content)
          })
        : window.shopfloor.library.getItem(target.itemId).then((itemResult) => {
            if (cancelled) return
            if (!itemResult) {
              toast.error('Library item not found — it may have been deleted.')
              onClose()
              return
            }
            setName(itemResult.name)
            setContent(itemResult.content)
          })

    load
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Failed to load the library item')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // target fields are stable for the life of one editor session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function handleSave(): Promise<void> {
    if (target.source === 'create') {
      if (name.trim() === '' || content.trim() === '') {
        toast.error('Name and content are both required.')
        return
      }
      setSaving(true)
      try {
        await window.shopfloor.library.createItem({ kind: target.kind, name: name.trim(), content })
        toast.success(`Created "${name.trim()}"`)
        onSaved?.()
        onClose()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to create the item')
      } finally {
        setSaving(false)
      }
      return
    }

    if (target.source === 'global') {
      // No Save button is rendered in this read-only mode (see `readOnly`
      // above) — this is just a type-safety backstop, not a reachable path.
      return
    }

    setSaving(true)
    try {
      const updated = await window.shopfloor.library.updateLocalCopy(target.projectPath, target.copyId, content)
      setLocalCopy(updated)
      toast.success('Saved.')
      onSaved?.()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  async function handlePublishBack(): Promise<void> {
    if (target.source !== 'local') return
    setPublishing(true)
    try {
      const result = await window.shopfloor.library.publishLocalCopyBack(target.projectPath, target.copyId)
      setLocalCopy(result.copy)
      toast.success(`Published back to global — now at v${result.item.version}.`)
      onSaved?.()
    } catch (err) {
      // Most notably the concurrency error from library-service.ts's
      // optimistic-concurrency check: another copy published first. Local
      // edits are left exactly as they are — nothing is clobbered or lost —
      // the developer can re-sync (by re-copying from the global item) and
      // retry.
      toast.error(err instanceof Error ? err.message : 'Failed to publish back to global')
    } finally {
      setPublishing(false)
    }
  }

  async function handleRequestSuggestion(instruction: string): Promise<void> {
    setAssistantState(startRequest())
    try {
      const result = await window.shopfloor.library.suggestContent(
        target.kind,
        content,
        instruction,
        target.source === 'local' ? target.projectPath : undefined
      )
      if (result.ok && result.content !== undefined) {
        setAssistantState(receiveProposal(content, result.content))
      } else {
        setAssistantState(receiveError(result.message ?? 'Could not get a suggestion.'))
      }
    } catch (err) {
      setAssistantState(receiveError(err instanceof Error ? err.message : 'Could not get a suggestion.'))
    }
  }

  function handleApplySuggestion(): void {
    // `applyProposal` is the one function in `assistantGate.ts` that can
    // hand back real content, and only does so for an actual pending
    // proposal — see that module's header comment for why this is the
    // approval gate, not just a convention. This still only updates the
    // in-memory `content` field, exactly like typing in the textarea does;
    // a separate explicit Save is still required to persist it (same as any
    // other freehand edit).
    const applied = applyProposal(assistantState)
    if (!applied) return
    setContent(applied.content)
    setAssistantState(applied.nextState)
  }

  function handleDiscardSuggestion(): void {
    setAssistantState(discardProposal())
  }

  const origin: Origin =
    target.source === 'local' && localCopy
      ? { kind: 'local', originName: localCopy.name, originVersion: localCopy.originVersion, dirty: localCopy.isDirty }
      : { kind: 'global' }

  const readOnly = target.source === 'global'

  if (loading) {
    return (
      <div style={{ padding: 20, color: T.muted, fontFamily: T.font, fontSize: 'var(--text-sm)' }}>Loading…</div>
    )
  }

  return (
    <div style={{ maxWidth: 640, fontFamily: T.font, color: T.ink }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <div style={{ fontSize: 'var(--text-2xs)', color: T.muted }}>
          {copy.label}
        </div>
        {target.source !== 'create' && (
          <OriginBadge origin={origin} onPublishBack={() => void handlePublishBack()} publishing={publishing} />
        )}
      </div>

      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        readOnly={target.source !== 'create'}
        placeholder={`${copy.label} name`}
        title={
          target.source === 'local'
            ? 'Renaming a local copy isn\u2019t supported yet \u2014 the name always matches the global item.'
            : target.source === 'global'
              ? 'Viewing the global item — copy it into a project to edit it.'
              : undefined
        }
        style={{
          width: '100%',
          background: 'transparent',
          border: 'none',
          borderBottom: `1px solid ${T.line}`,
          color: target.source !== 'create' ? T.muted : T.ink,
          fontFamily: T.font,
          fontSize: 'var(--text-lg)',
          fontWeight: 600,
          padding: '4px 0',
          marginBottom: 12
        }}
      />

      <label style={{ display: 'block', fontSize: 'var(--text-2xs)', color: T.muted, marginBottom: 4 }}>{copy.contentLabel}</label>
      <textarea
        value={content}
        onChange={(e) => (readOnly ? undefined : setContent(e.target.value))}
        readOnly={readOnly}
        rows={8}
        style={{
          width: '100%',
          background: T.floor,
          border: `1px solid ${T.line}`,
          color: readOnly ? T.muted : T.ink,
          fontFamily: T.font,
          fontSize: 'var(--text-sm)',
          padding: 10,
          resize: 'vertical'
        }}
      />

      {readOnly && (
        <div style={{ color: T.muted, fontSize: 'var(--text-xs)', marginTop: 6 }}>
          Viewing the global item — there&apos;s no direct way to edit a global item yet. Copy it into a
          project to get an editable local copy.
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        {!readOnly && (
          <Button size="sm" loading={saving} disabled={saving} onClick={() => void handleSave()}>
            {target.source === 'create' ? 'Create' : 'Save'}
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>

      <AssistantPanel
        kind={target.kind}
        hasContent={content.trim() !== ''}
        state={assistantState}
        onRequest={(instruction) => void handleRequestSuggestion(instruction)}
        onApply={handleApplySuggestion}
        onDiscard={handleDiscardSuggestion}
      />
    </div>
  )
}
