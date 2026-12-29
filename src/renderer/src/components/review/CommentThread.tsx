import * as React from 'react'
import type { GithubReviewComment } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { Textarea } from '@components/ui/Textarea'
import { relativeTime } from '@renderer/lib/relative-time'
import type { CommentDraft } from './use-comment-drafts'

export interface CommentFormProps {
  draft: CommentDraft
  label: string
  sending: boolean
  onChange: (draft: CommentDraft) => void
  onSend: () => void
  onDiscard: () => void
  children?: React.ReactNode
}

export function CommentForm({ draft, label, sending, onChange, onSend, onDiscard, children }: CommentFormProps): React.JSX.Element {
  return (
    <form
      className="flex max-w-[640px] flex-col gap-2 py-2"
      onSubmit={(event) => {
        event.preventDefault()
        onSend()
      }}
    >
      {children}
      <Textarea aria-label={label} autoFocus={draft.body === ''} rows={3} value={draft.body} disabled={sending} onChange={(event) => onChange({ ...draft, body: event.target.value })} />
      {draft.error != null && !sending && <p role="alert" className="break-words text-sm text-error">Not sent. {draft.error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={sending} disabled={draft.body.trim() === ''}>{draft.error != null ? 'Send again' : 'Send'}</Button>
        <Button type="button" size="sm" variant="ghost" disabled={sending} onClick={onDiscard}>Discard</Button>
      </div>
    </form>
  )
}

/** A comment on the code with the replies to it. */
export function CommentThread({ comments, where, children, onReply }: {
  comments: GithubReviewComment[]
  /** The lines it is about, when that is not clear from its place. */
  where?: string
  /** The reply that is being written. */
  children?: React.ReactNode
  onReply: () => void
}): React.JSX.Element {
  return (
    <div className="max-w-[640px] py-2 text-sm">
      {where != null && <p className="text-text-muted">{where}</p>}
      <ul>
        {comments.map(({ id, author, createdAt, body }) => (
          <li key={id} className="py-1.5">
            <span className="font-semibold text-text">{author}</span> <span className="text-text-muted">{relativeTime(createdAt)}</span>
            <p className="whitespace-pre-wrap break-words text-text">{body}</p>
          </li>
        ))}
      </ul>
      {children ?? <Button size="sm" variant="ghost" onClick={onReply}>Reply</Button>}
    </div>
  )
}
