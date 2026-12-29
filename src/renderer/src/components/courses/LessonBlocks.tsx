import * as React from 'react'
import { ArrowDown, ArrowUp, Code2, FileText, GripVertical, ListChecks, Sparkles, X } from 'lucide-react'
import type { LessonBlockInput, LessonBlockKind } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Textarea } from '@components/ui/Textarea'
import { errorReason } from '@renderer/lib/error-reason'
import type { Autosave } from '@renderer/lib/use-autosave'
import { cn } from '@renderer/lib/utils'
import { CodeTaskEditor } from './CodeTaskEditor'
import { newQuestion, QuizBlockEditor } from './QuizBlockEditor'

const KINDS: Record<LessonBlockKind, { Icon: typeof Code2; label: string }> = {
  text: { Icon: FileText, label: 'Text' },
  quiz: { Icon: ListChecks, label: 'Quiz' },
  'code-task': { Icon: Code2, label: 'Code task' }
}

interface Block extends LessonBlockInput {
  key: string
}

const withKey = (block: LessonBlockInput): Block => ({ ...block, key: crypto.randomUUID() })

function DraftDialog({ onDraft, onClose }: { onDraft: (blocks: LessonBlockInput[]) => void; onClose: () => void }): React.JSX.Element {
  const [about, setAbout] = React.useState('')
  const [audience, setAudience] = React.useState('')
  const [drafting, setDrafting] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  async function draft(): Promise<void> {
    setDrafting(true)
    setError(null)
    try {
      const { ok, blocks, message } = await window.shopfloor.lessonContent.generateFromDescription(
        about.trim(),
        audience.trim() === '' ? undefined : audience.trim()
      )
      if (ok && blocks != null) {
        onDraft(blocks)
        onClose()
        return
      }
      setError(message ?? 'The lesson could not be drafted.')
    } catch (err) {
      setError(errorReason(err, 'The lesson could not be drafted.'))
    }
    setDrafting(false)
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        title="Draft with AI"
        footer={
          <Button loading={drafting} disabled={drafting || about.trim() === ''} onClick={() => void draft()}>
            Draft
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <Textarea label="What is the lesson about?" value={about} onChange={(e) => setAbout(e.target.value)} />
          <Textarea label="Who is it for?" className="min-h-[56px]" value={audience} onChange={(e) => setAudience(e.target.value)} />
          {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export interface LessonBlocksProps {
  courseId: string
  lessonId: string
  ownProject: boolean
  autosave: Autosave
  onChange: (blocks: LessonBlockInput[]) => void
}

/** What is in a lesson, from top to bottom. */
export function LessonBlocks({ courseId, lessonId, ownProject, autosave, onChange }: LessonBlocksProps): React.JSX.Element {
  const [blocks, setBlocks] = React.useState<Block[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [drafting, setDrafting] = React.useState(false)
  const [dragged, setDragged] = React.useState<string | null>(null)
  const [over, setOver] = React.useState<string | null>(null)
  const { flush } = autosave

  React.useEffect(() => {
    let showing = true
    flush()
      .then(() => window.shopfloor.lessonContent.listBlocks(lessonId))
      .then((saved) => showing && setBlocks(saved.map((b) => ({ ...b, key: b.id }))))
      .catch((err: unknown) => showing && setError(errorReason(err, 'The lesson could not be read.')))
    return () => {
      showing = false
    }
  }, [lessonId, flush])

  if (error != null) return <p role="alert" className="text-sm text-error">{error}</p>
  if (blocks == null) return <p className="text-sm text-text-muted">Loading…</p>
  const all = blocks

  function change(next: Block[]): void {
    setBlocks(next)
    onChange(next.map(({ key: _key, ...block }) => block))
  }

  function moveTo(key: string, to: number): void {
    const from = all.findIndex((b) => b.key === key)
    if (from === -1 || from === to) return
    const next = all.slice()
    next.splice(to, 0, ...next.splice(from, 1))
    change(next)
  }

  function add(kind: LessonBlockKind): void {
    const content = {
      text: { textBody: '' },
      quiz: { questions: [newQuestion()] },
      'code-task': { codeTaskLessonId: lessonId }
    }[kind]
    change([...all, withKey({ kind, ...content })])
  }

  const hasCodeTask = all.some((b) => b.kind === 'code-task')

  return (
    <div>
      <ol className="divide-y divide-border">
        {all.map((block, i) => {
          const { Icon, label } = KINDS[block.kind]
          const name = `${label.toLowerCase()} ${i + 1}`
          return (
            <li
              key={block.key}
              aria-label={`${label} ${i + 1}`}
              className={cn('py-4 first:pt-0', over === block.key && dragged !== block.key && 'bg-bg-raised')}
              onDragOver={(e) => {
                if (dragged == null) return
                e.preventDefault()
                setOver(block.key)
              }}
              onDrop={(e) => {
                if (dragged == null) return
                e.preventDefault()
                moveTo(dragged, i)
              }}
            >
              <div className="mb-2 flex items-center gap-1 text-sm font-medium text-text">
                <span
                  draggable
                  title="Drag to move"
                  className="cursor-grab text-text-muted"
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move'
                    setDragged(block.key)
                  }}
                  onDragEnd={() => {
                    setDragged(null)
                    setOver(null)
                  }}
                >
                  <GripVertical size={16} />
                </span>
                <Icon size={14} className="mx-1 text-text-muted" />
                <span className="flex-1">{label}</span>
                <Button variant="ghost" size="icon" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => moveTo(block.key, i - 1)}>
                  <ArrowUp size={14} />
                </Button>
                <Button variant="ghost" size="icon" aria-label={`Move ${name} down`} disabled={i === all.length - 1} onClick={() => moveTo(block.key, i + 1)}>
                  <ArrowDown size={14} />
                </Button>
                <Button variant="ghost" size="icon" aria-label={`Remove ${name}`} onClick={() => change(all.filter((b) => b !== block))}>
                  <X size={14} />
                </Button>
              </div>
              {block.kind === 'text' && (
                <Textarea
                  autoResize
                  className="min-h-[120px]"
                  aria-label={`Text ${i + 1}`}
                  value={block.textBody ?? ''}
                  onChange={(e) => change(all.map((b) => (b === block ? { ...b, textBody: e.target.value } : b)))}
                />
              )}
              {block.kind === 'quiz' && (
                <QuizBlockEditor
                  questions={block.questions ?? []}
                  onChange={(questions) => change(all.map((b) => (b === block ? { ...b, questions } : b)))}
                />
              )}
              {block.kind === 'code-task' && <CodeTaskEditor courseId={courseId} lessonId={lessonId} ownProject={ownProject} autosave={autosave} />}
            </li>
          )
        })}
      </ol>
      <div className={cn('flex flex-wrap gap-2', all.length > 0 && 'border-t border-border pt-4')}>
        {(['text', 'quiz', 'code-task'] as const).map((kind) => {
          const { Icon, label } = KINDS[kind]
          return (
            <Button key={kind} variant="outline" size="sm" leftIcon={<Icon size={14} />} disabled={kind === 'code-task' && hasCodeTask} onClick={() => add(kind)}>
              Add {label.toLowerCase()}
            </Button>
          )
        })}
        <Button variant="outline" size="sm" leftIcon={<Sparkles size={14} />} onClick={() => setDrafting(true)}>
          Draft with AI
        </Button>
      </div>
      {drafting && (
        <DraftDialog
          onClose={() => setDrafting(false)}
          onDraft={(drafted) =>
            change([
              ...all,
              ...drafted
                .filter((b) => b.kind !== 'code-task' || !hasCodeTask)
                .map((b) => withKey(b.kind === 'code-task' ? { ...b, codeTaskLessonId: lessonId } : b))
            ])
          }
        />
      )}
    </div>
  )
}
