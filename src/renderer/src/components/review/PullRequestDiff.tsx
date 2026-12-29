import * as React from 'react'
import { ChevronDown, ChevronRight, Plus } from 'lucide-react'
import type { GithubPullRequestFile, GithubPullRequestSummary, GithubReviewComment } from '@shared/ipc-types'
import { Select } from '@components/ui/Select'
import { errorReason } from '@renderer/lib/error-reason'
import { CommentForm, CommentThread } from './CommentThread'
import { isAt, placeOf, readPatch, type Hunk, type PatchLine } from './patch'
import { draftKey, useCommentDrafts, type CommentDraft } from './use-comment-drafts'

/** Longer files start closed, so that a large pull request opens quickly. */
const LINES_SHOWN_AT_FIRST = 400

type LinePlace = Exclude<CommentDraft['place'], { replyTo: number }>
type LineDraft = CommentDraft & { place: LinePlace }

const LOOK: Record<PatchLine['type'], { sign: string; row: string; label: string | null }> = {
  add: { sign: '+', row: 'color-mix(in srgb, var(--color-success) 12%, transparent)', label: 'Added: ' },
  remove: { sign: '-', row: 'color-mix(in srgb, var(--color-error) 12%, transparent)', label: 'Removed: ' },
  same: { sign: ' ', row: 'transparent', label: null }
}

const lineName = ({ line, side }: { line: number; side: string }): string => (side === 'LEFT' ? `removed line ${line}` : `line ${line}`)

export interface PullRequestDiffProps {
  projectPath: string
  pullRequest: Pick<GithubPullRequestSummary, 'number' | 'headSha'>
  files: GithubPullRequestFile[]
}

/** The changed files, with the comments on their lines and a way to write one. */
export function PullRequestDiff({ projectPath, pullRequest: { number, headSha }, files }: PullRequestDiffProps): React.JSX.Element {
  const [comments, setComments] = React.useState<GithubReviewComment[]>([])
  const [error, setError] = React.useState<string | null>(null)
  const add = (added: GithubReviewComment[]): void =>
    setComments((now) => [...new Map([...now, ...added].map((comment) => [comment.id, comment])).values()].sort((a, b) => a.id - b.id))
  const { drafts, sending, save, discard, send } = useCommentDrafts(projectPath, number, (comment) => add([comment]))

  React.useEffect(() => {
    let left = false
    window.shopfloor.github.listReviewComments(projectPath, number).then(
      (list) => { if (!left) add(list) },
      (err: unknown) => { if (!left) setError(errorReason(err, 'The comments could not be read.')) }
    )
    return () => { left = true }
  }, [projectPath, number])

  const ids = new Set(comments.map((comment) => comment.id))
  const threads = comments
    .filter((comment) => comment.replyTo == null || !ids.has(comment.replyTo))
    .map((first) => [first, ...comments.filter((comment) => comment.replyTo === first.id)])
  const lineDrafts = drafts.filter((draft): draft is LineDraft => !('replyTo' in draft.place))

  function form(draft: CommentDraft, label: string, children?: React.ReactNode): React.JSX.Element {
    return (
      <CommentForm
        key={draftKey(draft.place)}
        draft={draft}
        label={label}
        sending={sending.has(draftKey(draft.place))}
        onChange={save}
        onSend={() => { void send(draft) }}
        onDiscard={() => discard(draft.place)}
      >
        {children}
      </CommentForm>
    )
  }

  function thread(list: GithubReviewComment[], placed: boolean): React.JSX.Element {
    const [first] = list
    const place = { replyTo: first.id }
    const reply = drafts.find((draft) => draftKey(draft.place) === draftKey(place))
    const lines = first.line != null && first.startLine != null && first.startLine !== first.line ? `Lines ${first.startLine} to ${first.line}` : undefined
    return (
      <CommentThread key={first.id} comments={list} where={placed ? lines : first.path} onReply={() => save({ place, body: '' })}>
        {reply != null ? form(reply, `Reply to ${first.author}`) : undefined}
      </CommentThread>
    )
  }

  // What belongs to an older version of the code has no line to stand beside.
  const shown = files.map((file) => ({ file, hunks: file.patch != null ? readPatch(file.patch) : [] }))
  const has = (path: string, at: { line: number | null; side: 'LEFT' | 'RIGHT' }): boolean =>
    shown.some(({ file, hunks }) => file.filename === path && hunks.some((hunk) => hunk.lines.some((line) => isAt(line, at))))
  const placed = (draft: LineDraft): boolean => draft.place.commitSha === headSha && has(draft.place.path, draft.place)
  const looseThreads = threads.filter(([first]) => !has(first.path, first))
  const looseDrafts = lineDrafts.filter((draft) => !placed(draft))

  return (
    <div className="text-sm">
      {error != null && <p role="alert" className="py-2 text-error">{error}</p>}
      {shown.map(({ file, hunks }) => (
        <DiffFile
          key={file.filename}
          file={file}
          hunks={hunks}
          commented={threads.filter(([first]) => first.path === file.filename && has(first.path, first)).length}
          open={lineDrafts.some((draft) => placed(draft) && draft.place.path === file.filename)}
          onComment={(place) => {
            const draft: LineDraft = { place: { ...place, path: file.filename, commitSha: headSha }, body: '' }
            if (!drafts.some((known) => draftKey(known.place) === draftKey(draft.place))) save(draft)
          }}
          below={(line, hunk) => [
            ...threads.filter(([first]) => first.path === file.filename && isAt(line, first)).map((list) => thread(list, true)),
            ...lineDrafts
              .filter((draft) => placed(draft) && draft.place.path === file.filename && isAt(line, draft.place))
              .map((draft) => form(draft, `Comment on ${lineName(draft.place)}`, <FirstLine draft={draft} hunk={hunk} onChange={save} />))
          ]}
        />
      ))}
      {looseThreads.length + looseDrafts.length > 0 && (
        <section className="border-b border-border py-3">
          <h2 className="font-semibold text-text">On code that has changed since</h2>
          {looseThreads.map((list) => thread(list, false))}
          {looseDrafts.map((draft) => form(draft, `Comment on ${draft.place.path}, ${lineName(draft.place)}`, <p className="text-text-muted">{draft.place.path}, {lineName(draft.place)}</p>))}
        </section>
      )}
    </div>
  )
}

/** Where the comment starts: at its own line, or at an earlier one of the same part. */
function FirstLine({ draft, hunk, onChange }: { draft: LineDraft; hunk: Hunk; onChange: (draft: LineDraft) => void }): React.JSX.Element {
  const end = hunk.lines.findIndex((line) => isAt(line, draft.place))
  const from = hunk.lines.findIndex((line) => draft.place.start != null && isAt(line, draft.place.start))
  return (
    <div className="flex items-center gap-2 text-text-muted">
      From
      <Select
        ariaLabel="First line"
        value={String(from === -1 ? end : from)}
        options={hunk.lines.slice(0, end + 1).map((line, i) => ({ value: String(i), label: lineName(placeOf(line)) })).reverse()}
        onValueChange={(value) => {
          const { start: _start, ...place } = draft.place
          onChange({ ...draft, place: Number(value) === end ? place : { ...place, start: placeOf(hunk.lines[Number(value)]) } })
        }}
      />
      to {lineName(draft.place)}
    </div>
  )
}

function DiffFile({ file, hunks, commented, open, onComment, below }: {
  file: GithubPullRequestFile
  hunks: Hunk[]
  commented: number
  /** It has a comment that is being written. */
  open: boolean
  onComment: (place: ReturnType<typeof placeOf>) => void
  below: (line: PatchLine, hunk: Hunk) => React.JSX.Element[]
}): React.JSX.Element {
  const [expanded, setExpanded] = React.useState(open || file.additions + file.deletions <= LINES_SHOWN_AT_FIRST)
  const Arrow = expanded ? ChevronDown : ChevronRight
  return (
    <section aria-label={file.filename} className="border-b border-border">
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="flex w-full items-center gap-2 py-2 text-left font-mono text-xs text-text">
        <Arrow size={14} aria-hidden="true" className="shrink-0" />
        <span className="min-w-0 flex-1 break-all">{file.filename}</span>
        {commented > 0 && <span className="font-sans text-text-muted">{commented} comment{commented === 1 ? '' : 's'}</span>}
        <span className="text-success">+{file.additions}</span>
        <span className="text-error">-{file.deletions}</span>
      </button>
      {expanded && hunks.length === 0 && <p className="pb-3 text-text-muted">GitHub shows no text for this file.</p>}
      {expanded && hunks.length > 0 && (
        <div className="mb-3 bg-floor font-mono text-xs leading-relaxed">
          {hunks.map((hunk) => (
            <React.Fragment key={hunk.header}>
              <div className="px-3 py-1 text-text-muted">{hunk.header}</div>
              {hunk.lines.map((line, i) => {
                const { sign, row, label } = LOOK[line.type]
                const place = placeOf(line)
                const under = below(line, hunk)
                return (
                  <React.Fragment key={i}>
                    <div className="group flex" style={{ background: row }}>
                      <span aria-hidden="true" className="w-10 shrink-0 select-none pr-2 text-right text-text-muted">{line.before}</span>
                      <span aria-hidden="true" className="w-10 shrink-0 select-none pr-2 text-right text-text-muted">{line.after}</span>
                      <button
                        type="button"
                        aria-label={`Comment on ${lineName(place)}`}
                        onClick={() => onComment(place)}
                        className="w-6 shrink-0 text-text opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                      >
                        <Plus size={14} aria-hidden="true" className="mx-auto" />
                      </button>
                      <span aria-hidden="true" className="w-4 shrink-0 select-none text-text-muted">{sign}</span>
                      {label != null && <span className="sr-only">{label}</span>}
                      <span className="min-w-0 flex-1 whitespace-pre-wrap break-all pr-3 text-text">{line.text}</span>
                    </div>
                    {under.length > 0 && <div className="divide-y divide-border border-y border-border bg-bg pl-24 pr-3 font-sans">{under}</div>}
                  </React.Fragment>
                )
              })}
            </React.Fragment>
          ))}
        </div>
      )}
    </section>
  )
}
