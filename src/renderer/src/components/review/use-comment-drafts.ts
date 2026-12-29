import * as React from 'react'
import type { GithubReviewComment, PostReviewCommentParams } from '@shared/ipc-types'
import { errorReason } from '@renderer/lib/error-reason'

export type CommentDraft = PostReviewCommentParams & {
  /** Why it was not sent. */
  error?: string
}

export function draftKey(place: CommentDraft['place']): string {
  return 'replyTo' in place ? `reply ${place.replyTo}` : `${place.commitSha} ${place.path} ${place.side} ${place.line}`
}

type Drafts = Record<string, CommentDraft>

/**
 * The comments of one pull request that are being written. They are kept on
 * this computer until GitHub has them, so that a failed one is still there
 * after leaving the page or closing the app.
 */
export function useCommentDrafts(projectPath: string, prNumber: number, onSent: (comment: GithubReviewComment) => void): {
  drafts: CommentDraft[]
  sending: ReadonlySet<string>
  save: (draft: CommentDraft) => void
  discard: (place: CommentDraft['place']) => void
  send: (draft: CommentDraft) => Promise<void>
} {
  const store = `review-comments:${projectPath}:${prNumber}`
  const read = React.useCallback((): Drafts => {
    try {
      return JSON.parse(localStorage.getItem(store) ?? '{}') as Drafts
    } catch {
      return {}
    }
  }, [store])
  const [drafts, setDrafts] = React.useState(read)
  const [sending, setSending] = React.useState<ReadonlySet<string>>(new Set())

  // What is stored is the truth: a comment can come back after its page was left.
  const change = (key: string, draft: CommentDraft | null): void => {
    const { [key]: _old, ...others } = read()
    const next = draft == null ? others : { ...others, [key]: draft }
    if (Object.keys(next).length === 0) localStorage.removeItem(store)
    else localStorage.setItem(store, JSON.stringify(next))
    setDrafts(next)
  }

  return {
    drafts: Object.values(drafts),
    sending,
    save: (draft) => change(draftKey(draft.place), draft),
    discard: (place) => change(draftKey(place), null),
    send: async (draft) => {
      const key = draftKey(draft.place)
      setSending((now) => new Set(now).add(key))
      try {
        onSent(await window.shopfloor.github.postReviewComment(projectPath, prNumber, { place: draft.place, body: draft.body.trim() }))
        change(key, null)
      } catch (err) {
        change(key, { ...draft, error: errorReason(err, 'GitHub did not take the comment.') })
      } finally {
        setSending((now) => new Set([...now].filter((k) => k !== key)))
      }
    }
  }
}
