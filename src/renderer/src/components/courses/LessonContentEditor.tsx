import React, { useEffect, useState } from 'react'
import { GripVertical, FileText, Code2, ListChecks, Plus, X, Sparkles, Loader2 } from 'lucide-react'
import type {
  LessonBlock,
  LessonBlockInput,
  LessonBlockKind,
  QuizQuestionInput,
  QuizQuestionType
} from '@shared/ipc-types'
import { toast } from '../ui/Toast'

// ---------------------------------------------------------------------------
// M6-06 (developer-confirmed scope addition) — the lesson-content-block
// editor: a single lesson's own text/code-task/quiz blocks, modeled on
// CourseBuilder.stories.tsx's vertical block list (dedicated grip-icon drag
// handle per block). The code-task block is a reference/placeholder into
// M6-09's code-task authoring surface, not a reimplementation of it. Quiz
// authoring (question text + options + correct-answer marking for MC;
// question text + expected-answer field for open-ended) is designed
// minimally here — no prototype existed for it anywhere in
// `.context/designs/`.
// ---------------------------------------------------------------------------

const BLOCK_META: Record<LessonBlockKind, { icon: React.ReactNode; label: string }> = {
  text: { icon: <FileText size={14} />, label: 'Text' },
  'code-task': { icon: <Code2 size={14} />, label: 'Code task' },
  quiz: { icon: <ListChecks size={14} />, label: 'Quiz' }
}

interface DraftBlock extends LessonBlockInput {
  key: string
}

function toDraft(blocks: LessonBlock[]): DraftBlock[] {
  return blocks.map((b) => ({ key: b.id, ...b }))
}

function emptyBlock(kind: LessonBlockKind, lessonId: string): DraftBlock {
  const key = crypto.randomUUID()
  if (kind === 'text') return { key, kind, textBody: '' }
  if (kind === 'code-task') return { key, kind, codeTaskLessonId: lessonId }
  return { key, kind, questions: [] }
}

function emptyQuestion(questionType: QuizQuestionType): QuizQuestionInput {
  return questionType === 'multiple-choice'
    ? { questionType, prompt: '', options: [{ id: crypto.randomUUID(), text: '' }], correctOptionId: undefined }
    : { questionType, prompt: '', expectedAnswer: '' }
}

function QuizBlockEditor({
  questions,
  onChange
}: {
  questions: QuizQuestionInput[]
  onChange: (questions: QuizQuestionInput[]) => void
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-3 mt-2">
      {questions.map((q, qi) => (
        <div key={qi} className="rounded p-2.5" style={{ border: '1px solid var(--color-border)' }}>
          <div className="flex items-center gap-2 mb-1.5">
            <select
              value={q.questionType}
              onChange={(e) => {
                const next = questions.slice()
                next[qi] = emptyQuestion(e.target.value as QuizQuestionType)
                onChange(next)
              }}
              className="text-xs rounded px-1 py-0.5"
              style={{ backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
            >
              <option value="multiple-choice">Multiple choice / exact answer</option>
              <option value="open-ended">Open-ended</option>
            </select>
            <button
              type="button"
              aria-label="Remove question"
              onClick={() => onChange(questions.filter((_, i) => i !== qi))}
            >
              <X size={13} />
            </button>
          </div>
          <input
            placeholder="Question text"
            value={q.prompt}
            onChange={(e) => {
              const next = questions.slice()
              next[qi] = { ...q, prompt: e.target.value }
              onChange(next)
            }}
            className="w-full text-sm px-2 py-1 rounded mb-1.5"
            style={{ backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
          />
          {q.questionType === 'multiple-choice' ? (
            <div className="flex flex-col gap-1">
              {(q.options ?? []).map((opt, oi) => (
                <div key={opt.id} className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    name={`correct-${qi}`}
                    checked={q.correctOptionId === opt.id}
                    onChange={() => {
                      const next = questions.slice()
                      next[qi] = { ...q, correctOptionId: opt.id }
                      onChange(next)
                    }}
                    aria-label={`Mark option ${oi + 1} correct`}
                  />
                  <input
                    value={opt.text}
                    onChange={(e) => {
                      const nextOptions = (q.options ?? []).slice()
                      nextOptions[oi] = { ...opt, text: e.target.value }
                      const next = questions.slice()
                      next[qi] = { ...q, options: nextOptions }
                      onChange(next)
                    }}
                    placeholder={`Option ${oi + 1}`}
                    className="flex-1 text-xs px-2 py-1 rounded"
                    style={{ backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
                  />
                </div>
              ))}
              <button
                type="button"
                onClick={() => {
                  const next = questions.slice()
                  next[qi] = {
                    ...q,
                    options: [...(q.options ?? []), { id: crypto.randomUUID(), text: '' }]
                  }
                  onChange(next)
                }}
                className="self-start text-2xs mt-0.5"
                style={{ color: 'var(--color-text-faint)' }}
              >
                + Add option
              </button>
            </div>
          ) : (
            <textarea
              placeholder="Expected answer / rubric (open-ended grading is wired up by a later phase)"
              value={q.expectedAnswer ?? ''}
              onChange={(e) => {
                const next = questions.slice()
                next[qi] = { ...q, expectedAnswer: e.target.value }
                onChange(next)
              }}
              className="w-full text-xs px-2 py-1 rounded"
              style={{ backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
              rows={2}
            />
          )}
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...questions, emptyQuestion('multiple-choice')])}
        className="self-start inline-flex items-center gap-1 text-xs"
        style={{ color: 'var(--color-accent)' }}
      >
        <Plus size={12} /> Add question
      </button>
    </div>
  )
}

function BlockCard({
  block,
  onChange,
  onRemove,
  onOpenCodeTask
}: {
  block: DraftBlock
  onChange: (block: DraftBlock) => void
  onRemove: () => void
  onOpenCodeTask?: (codeTaskLessonId: string) => void
}): React.JSX.Element {
  const meta = BLOCK_META[block.kind]
  return (
    <div className="rounded-md px-3 py-2.5" style={{ border: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg-subtle)' }}>
      <div className="flex items-center gap-2.5">
        <span style={{ color: 'var(--color-text-faint)', cursor: 'grab' }} aria-hidden>
          <GripVertical size={16} />
        </span>
        <span
          className="inline-flex items-center gap-1 text-2xs rounded-full px-2 py-0.5 shrink-0"
          style={{ backgroundColor: 'var(--color-accent-subtle, transparent)', color: 'var(--color-accent)' }}
        >
          {meta.icon} {meta.label}
        </span>
        <span className="text-sm flex-1" style={{ color: 'var(--color-text)' }}>
          {block.kind === 'text' ? (block.textBody != null && block.textBody !== '' ? block.textBody.slice(0, 40) : 'Untitled text block') : null}
          {block.kind === 'code-task' ? `Code task (lesson ${block.codeTaskLessonId ?? ''})` : null}
          {block.kind === 'quiz' ? `Quiz — ${block.questions?.length ?? 0} question(s)` : null}
        </span>
        <button type="button" aria-label="Remove block" onClick={onRemove}>
          <X size={14} />
        </button>
      </div>

      {block.kind === 'text' && (
        <textarea
          value={block.textBody ?? ''}
          onChange={(e) => onChange({ ...block, textBody: e.target.value })}
          placeholder="Lesson body (markdown)"
          className="w-full mt-2 text-sm px-2 py-1.5 rounded"
          style={{ backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
          rows={4}
        />
      )}

      {block.kind === 'code-task' && (
        <div className="mt-2 flex items-center justify-between text-xs rounded px-2 py-1.5" style={{ border: '1px dashed var(--color-border)', color: 'var(--color-text-faint)' }}>
          <span>Code-task content is authored in the dedicated code-task editor (M6-09).</span>
          {onOpenCodeTask && block.codeTaskLessonId && (
            <button
              type="button"
              onClick={() => onOpenCodeTask(block.codeTaskLessonId as string)}
              className="shrink-0 ml-2 underline"
              style={{ color: 'var(--color-accent)' }}
            >
              Open editor
            </button>
          )}
        </div>
      )}

      {block.kind === 'quiz' && (
        <QuizBlockEditor questions={block.questions ?? []} onChange={(questions) => onChange({ ...block, questions })} />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// M6-12 — AI draft assist. Mirrors PipelineBuilder.tsx's
// "describe a pipeline in plain text" flow (M2-06) literally, not just in
// spirit, per AiDraftAssist.stories.tsx: one free-text description field +
// an optional "who is this for" field, a single Generate action, and on
// success the result is applied DIRECTLY into this editor's own editable
// `draft` state via `applyDraftBlocks` below — never through `onSave`, so
// nothing is persisted until the author explicitly saves. On failure the
// draft is left exactly as it was (never cleared, never blocked) and a
// toast explains why.
// ---------------------------------------------------------------------------
function AiDraftPrompt({
  generating,
  onGenerate
}: {
  generating: boolean
  onGenerate: (description: string, audience: string) => void
}): React.JSX.Element {
  const [description, setDescription] = useState('')
  const [audience, setAudience] = useState('')

  return (
    <div
      className="rounded-lg p-5 max-w-lg mx-auto"
      style={{ border: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg-subtle)' }}
    >
      <div className="flex items-center gap-2 mb-3">
        <Sparkles size={16} color="var(--color-accent)" />
        <div className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
          Draft this lesson with AI
        </div>
      </div>
      <label className="block text-xs font-medium mb-1" style={{ color: 'var(--color-text-muted)' }}>
        What's this lesson about?
      </label>
      <textarea
        disabled={generating}
        rows={2}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="e.g. Programming fundamentals for someone who has never written code before — variables, loops, and arrays."
        className="w-full rounded-md px-2.5 py-2 text-sm mb-3"
        style={{ border: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-text)' }}
      />
      <label className="block text-xs font-medium mb-1" style={{ color: 'var(--color-text-muted)' }}>
        Who is this for? <span style={{ color: 'var(--color-text-faint)', fontWeight: 400 }}>(optional, helps the draft)</span>
      </label>
      <input
        disabled={generating}
        value={audience}
        onChange={(e) => setAudience(e.target.value)}
        placeholder="e.g. Complete beginners — no prior coding experience"
        className="w-full rounded-md px-2.5 py-2 text-sm mb-4"
        style={{ border: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-text)' }}
      />
      <button
        type="button"
        disabled={generating || description.trim() === ''}
        onClick={() => onGenerate(description.trim(), audience.trim())}
        className="inline-flex items-center gap-2 text-sm rounded-md px-4 py-2 w-full justify-center"
        style={{ backgroundColor: 'var(--color-accent)', color: 'var(--color-on-accent)', opacity: generating ? 0.7 : 1 }}
      >
        {generating ? (
          <>
            <Loader2 size={14} className="animate-spin" /> Drafting lesson…
          </>
        ) : (
          <>
            <Sparkles size={14} /> Generate draft
          </>
        )}
      </button>
      <div className="text-2xs mt-2 text-center" style={{ color: 'var(--color-text-faint)' }}>
        Nothing is saved yet — you'll land in the normal editor to review and change anything.
      </div>
    </div>
  )
}

export interface LessonContentEditorProps {
  lessonId: string
  blocks: LessonBlock[]
  onSave: (blocks: LessonBlockInput[]) => void
  onOpenCodeTask?: (codeTaskLessonId: string) => void
}

export function LessonContentEditor({
  lessonId,
  blocks,
  onSave,
  onOpenCodeTask
}: LessonContentEditorProps): React.JSX.Element {
  const [draft, setDraft] = useState<DraftBlock[]>(toDraft(blocks))
  const [generating, setGenerating] = useState(false)
  // Toggles the smaller "Draft more with AI" toolbar prompt open — only
  // relevant once blocks already exist; the empty-state prompt below is
  // always shown instead when there are none.
  const [showDraftPrompt, setShowDraftPrompt] = useState(false)

  useEffect(() => {
    setDraft(toDraft(blocks))
  }, [blocks])

  function commit(next: DraftBlock[]): void {
    setDraft(next)
    onSave(next.map(({ key: _key, ...rest }) => rest))
  }

  // M6-12: applies a generated draft directly into this editor's own
  // editable state — deliberately NOT routed through `commit`/`onSave`.
  // The author must still take the editor's existing explicit save action
  // (the same one hand-authored edits use) for anything to persist.
  function applyDraftBlocks(generated: LessonBlockInput[]): void {
    setDraft(generated.map((b) => ({ key: crypto.randomUUID(), ...b })))
  }

  // Never throws, never blocks the editor: on any failure mode the draft is
  // left exactly as it was (empty if it was empty, unchanged if it had
  // content) and a toast explains why — matching PipelineBuilder.tsx's
  // generate-from-description fallback behavior.
  async function handleGenerate(description: string, audience: string): Promise<void> {
    if (description === '' || generating) return
    setGenerating(true)
    try {
      const result = await window.shopfloor.lessonContent.generateFromDescription(
        description,
        audience === '' ? undefined : audience
      )
      if (result.ok && result.blocks != null) {
        applyDraftBlocks(result.blocks)
        toast.success('Lesson drafted — review each block, edit anything, then save when ready.')
      } else {
        toast.error(result.message ?? 'Draft generation failed — build it manually, or try again.')
      }
    } catch {
      toast.error('Draft generation failed — build it manually, or try again.')
    } finally {
      setGenerating(false)
      setShowDraftPrompt(false)
    }
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-4 py-2.5 border-b" style={{ borderColor: 'var(--color-border)' }}>
        <div className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
          Lesson content
        </div>
        <div className="flex items-center gap-1.5">
          {(['text', 'code-task', 'quiz'] as LessonBlockKind[]).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => commit([...draft, emptyBlock(kind, lessonId)])}
              className="inline-flex items-center gap-1.5 text-xs rounded px-2.5 py-1.5"
              style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
            >
              {BLOCK_META[kind].icon} Add {BLOCK_META[kind].label}
            </button>
          ))}
          {/* M6-12: once any block exists, AI drafting is a smaller toolbar
              action alongside manual authoring (not the equally-sized
              empty-state alternative below) — per CourseBuilder.stories.tsx's
              "Key decisions". */}
          {draft.length > 0 && (
            <button
              type="button"
              disabled={generating}
              onClick={() => setShowDraftPrompt((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs rounded-md px-2.5 py-1.5"
              style={{
                border: '1px solid var(--color-accent)',
                color: 'var(--color-accent)',
                backgroundColor: showDraftPrompt ? 'var(--color-accent-subtle, transparent)' : 'transparent'
              }}
            >
              <Sparkles size={13} /> Draft more with AI
            </button>
          )}
        </div>
      </div>
      {draft.length > 0 && showDraftPrompt && (
        <div className="px-4 pt-4" style={{ borderBottom: '1px solid var(--color-border)' }}>
          <AiDraftPrompt generating={generating} onGenerate={(d, a) => void handleGenerate(d, a)} />
        </div>
      )}
      <div className="flex-1 overflow-auto p-4">
        {draft.length === 0 ? (
          <div className="flex flex-col gap-4 max-w-lg mx-auto mt-6">
            <AiDraftPrompt generating={generating} onGenerate={(d, a) => void handleGenerate(d, a)} />
            <div className="text-sm text-center" style={{ color: 'var(--color-text-faint)' }}>
              — or add a text, code-task, or quiz block above to build manually —
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2 max-w-2xl">
            {draft.map((block, i) => (
              <BlockCard
                key={block.key}
                block={block}
                onChange={(updated) => {
                  const next = draft.slice()
                  next[i] = updated
                  commit(next)
                }}
                onRemove={() => commit(draft.filter((_, idx) => idx !== i))}
                onOpenCodeTask={onOpenCodeTask}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
