import { Dialog, DialogContent } from '@components/ui/Dialog'
import * as React from 'react'
import type {
  ExperienceLevel,
  GithubPullRequestFile,
  GithubPullRequestSummary,
  PrComprehensionQuestion
} from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { errorMessage } from '@renderer/lib/utils'

// M3-09: the real PR review/approve flow. M3-04 built the GitHub integration
// (list PRs, read a diff, comment, approve/request-changes, merge) at the
// service layer only — this is the first renderer UI to call any of it
// (confirmed by grepping src/renderer for those preload methods before
// starting: no hits outside this file and its test).
//
// The comprehension gate below follows
// `.context/implementations/ux-designer-m3-phase-c3.md` /
// `src/stories/PRComprehensionGate.stories.tsx` structure (stage machine,
// inline placement directly above the Approve/Request changes row, Approve
// as the gate itself rather than a separate step) — adapted to call the real
// `window.shopfloor.github.*` methods instead of the story's hardcoded
// sample data, and using this app's actual `Button`/token classes instead of
// the throwaway's raw inline styles.
//
// "Full" explanation level is `experienceLevel === 'new'` — see
// `ProjectSetupWizard.tsx`'s `EXPERIENCE_LEVELS`; there is no literal 'full'
// value anywhere in this codebase.
type GateStage = 'none' | 'generating' | 'asking' | 'blocked' | 'correct'

export interface PullRequestReviewPanelProps {
  projectPath: string
  /** Opens the project's GitHub setup, offered when the list can't be read. */
  onSetUpGithub: () => void
}

export function PullRequestReviewPanel({ projectPath, onSetUpGithub }: PullRequestReviewPanelProps): React.JSX.Element {
  const [experienceLevel, setExperienceLevel] = React.useState<ExperienceLevel | null>(null)
  const [prs, setPrs] = React.useState<GithubPullRequestSummary[]>([])
  const [listLoading, setListLoading] = React.useState(true)
  const [listError, setListError] = React.useState<string | null>(null)
  const [selectedNumber, setSelectedNumber] = React.useState<number | null>(null)

  const [diffFiles, setDiffFiles] = React.useState<GithubPullRequestFile[]>([])
  const [diffLoading, setDiffLoading] = React.useState(false)
  const [diffError, setDiffError] = React.useState<string | null>(null)

  const [gateStage, setGateStage] = React.useState<GateStage>('none')
  const [question, setQuestion] = React.useState<PrComprehensionQuestion | null>(null)
  const [selectedChoiceId, setSelectedChoiceId] = React.useState<string | null>(null)
  const [blockMessage, setBlockMessage] = React.useState<string | null>(null)

  const [reviewSubmitting, setReviewSubmitting] = React.useState(false)
  const [reviewComment, setReviewComment] = React.useState('')
  const [reviewError, setReviewError] = React.useState<string | null>(null)
  const [reviewResult, setReviewResult] = React.useState<'approved' | 'changes_requested' | null>(null)

  // M5-02: merge action. `headRef` (already in `selectedPr`) is threaded
  // through so the main process can resolve the run that produced this PR
  // (via `runs.branch_name`) and persist the merge SHA against it.
  const [confirmMerge, setConfirmMerge] = React.useState(false)
  const [mergeSubmitting, setMergeSubmitting] = React.useState(false)
  const [mergeError, setMergeError] = React.useState<string | null>(null)
  const [mergeResult, setMergeResult] = React.useState<string | null>(null)

  // Experience level + PR list, once per project.
  React.useEffect(() => {
    window.shopfloor.settings
      .getExperienceLevel()
      .then(setExperienceLevel)
      .catch(() => setExperienceLevel(null))

    setListLoading(true)
    setListError(null)
    window.shopfloor.github
      .listPullRequests(projectPath)
      .then(setPrs)
      .catch((err: unknown) => {
        setListError(errorMessage(err))
      })
      .finally(() => setListLoading(false))
  }, [projectPath])

  const selectedPr = prs.find((pr) => pr.number === selectedNumber) ?? null

  // Reset per-PR state (diff, gate, review outcome) whenever the selected PR changes.
  React.useEffect(() => {
    setDiffFiles([])
    setDiffError(null)
    setGateStage('none')
    setQuestion(null)
    setSelectedChoiceId(null)
    setBlockMessage(null)
    setReviewComment('')
    setReviewError(null)
    setReviewResult(null)
    setMergeError(null)
    setMergeResult(null)

    if (selectedPr == null) return

    setDiffLoading(true)
    window.shopfloor.github
      .getPullRequestDiff(projectPath, selectedPr.number)
      .then(setDiffFiles)
      .catch((err: unknown) => {
        setDiffError(err instanceof Error ? err.message : 'Failed to load the diff')
      })
      .finally(() => setDiffLoading(false))
    // Keyed on the PR number: refreshing the list creates a new selectedPr object
    // for the same PR, which must not discard an in-progress review.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectPath, selectedPr?.number])

  async function startGate(): Promise<void> {
    if (selectedPr == null) return
    setGateStage('generating')
    setSelectedChoiceId(null)
    try {
      const result = await window.shopfloor.github.generateComprehensionQuestion(
        projectPath,
        selectedPr.number,
        selectedPr.title
      )
      if (!result.ok || result.question == null) {
        // Decision #1 (open question from the design pass): a generation
        // failure (no provider configured, the call failing) hard-blocks,
        // exactly like a wrong answer — approving with zero comprehension
        // check at the Full level is worse than being stuck.
        setGateStage('blocked')
        setBlockMessage(result.message ?? 'Could not prepare a comprehension question — approval stays blocked.')
        setQuestion(null)
        return
      }
      setQuestion(result.question)
      setGateStage('asking')
    } catch (err) {
      setGateStage('blocked')
      setBlockMessage(err instanceof Error ? err.message : 'Could not prepare a comprehension question — approval stays blocked.')
      setQuestion(null)
    }
  }

  async function handleSubmitAnswer(): Promise<void> {
    if (question == null || selectedChoiceId == null) return
    try {
      const result = await window.shopfloor.github.checkComprehensionAnswer(question.questionId, selectedChoiceId)
      if (!result.ok) {
        setGateStage('blocked')
        setBlockMessage(result.message ?? 'Something went wrong checking that answer — approval stays blocked.')
        return
      }
      if (result.correct) {
        setGateStage('correct')
        setBlockMessage(null)
        return
      }
      // Decision #2 (open question from the design pass): on a wrong
      // answer, regenerate a fresh question rather than re-asking the same
      // one, so a retry can't just pattern-match the right choice after a
      // miss. The block message stays up (not dismissible) while the next
      // question is prepared.
      setGateStage('blocked')
      setBlockMessage("That's not what this diff does. Approval stays blocked — preparing another question…")
      await startGate()
    } catch (err) {
      setGateStage('blocked')
      setBlockMessage(err instanceof Error ? err.message : 'Something went wrong checking that answer — approval stays blocked.')
    }
  }

  async function submitReview(event: 'APPROVE' | 'REQUEST_CHANGES'): Promise<void> {
    if (selectedPr == null) return
    setReviewSubmitting(true)
    setReviewError(null)
    try {
      const body = reviewComment.trim()
      await window.shopfloor.github.submitReview(
        projectPath,
        selectedPr.number,
        body === '' ? { event } : { event, body },
        selectedPr.headRef
      )
      setReviewResult(event === 'APPROVE' ? 'approved' : 'changes_requested')
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed to submit the review')
    } finally {
      setReviewSubmitting(false)
    }
  }

  async function handleMerge(): Promise<void> {
    if (selectedPr == null) return
    setMergeSubmitting(true)
    setMergeError(null)
    try {
      const result = await window.shopfloor.github.mergePullRequest(
        projectPath,
        selectedPr.number,
        { method: 'merge' },
        selectedPr.headRef
      )
      if (!result.merged) {
        setMergeError(result.message || 'GitHub reported the merge did not complete.')
        return
      }
      setMergeResult(result.sha)
      // A merged PR is no longer "open" — refresh the list so it drops out,
      // same as GitHub's own UI would show.
      const refreshed = await window.shopfloor.github.listPullRequests(projectPath)
      setPrs(refreshed)
      setSelectedNumber(null)
    } catch (err) {
      setMergeError(err instanceof Error ? err.message : 'Failed to merge the pull request')
    } finally {
      setMergeSubmitting(false)
    }
  }

  function handleApproveClick(): void {
    if (experienceLevel !== 'new') {
      void submitReview('APPROVE')
      return
    }
    if (gateStage === 'correct') {
      void submitReview('APPROVE')
      return
    }
    if (gateStage === 'none') {
      void startGate()
    }
    // generating / asking / blocked: button is disabled, nothing to do.
  }

  // Someone new to the code passes the same check to merge as to approve.
  const mergeBlocked = experienceLevel === 'new' && gateStage !== 'correct'

  const requestChangesDisabled = reviewSubmitting || reviewResult != null || reviewComment.trim() === ''
  const approveDisabled =
    reviewSubmitting ||
    reviewResult != null ||
    (experienceLevel === 'new' && (gateStage === 'generating' || gateStage === 'asking' || gateStage === 'blocked'))

  return (
    <div style={{ display: 'flex', height: '100%', color: 'var(--color-text)' }}>
      <div
        style={{
          width: 260,
          borderRight: '1px solid var(--color-border)',
          overflowY: 'auto',
          padding: '12px 0'
        }}
      >
        <div
          style={{
            padding: '0 14px 10px',
            fontSize: 'var(--text-2xs)',
            fontWeight: 700,
            color: 'var(--color-text-faint)'
          }}
        >
          Open pull requests
        </div>
        {listLoading && (
          <p style={{ padding: '0 14px', fontSize: 'var(--text-xs)', color: 'var(--color-text-faint)' }}>Loading…</p>
        )}
        {listError != null && (
          <div className="flex flex-col items-start gap-2 px-3.5">
            <p role="alert" className="break-words text-xs text-error">
              {listError}
            </p>
            <Button variant="secondary" size="sm" onClick={onSetUpGithub}>
              Change GitHub setup
            </Button>
          </div>
        )}
        {!listLoading && listError == null && prs.length === 0 && (
          <p style={{ padding: '0 14px', fontSize: 'var(--text-xs)', color: 'var(--color-text-faint)' }}>
            No open pull requests.
          </p>
        )}
        {prs.map((pr) => (
          <button
            key={pr.number}
            type="button"
            data-testid={`pr-list-item-${pr.number}`}
            onClick={() => setSelectedNumber(pr.number)}
            style={{
              display: 'block',
              width: '100%',
              textAlign: 'left',
              padding: '8px 14px',
              background: pr.number === selectedNumber ? 'var(--color-bg-subtle)' : 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--color-text)'
            }}
          >
            <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600 }}>#{pr.number} {pr.title}</div>
            <div style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-faint)', marginTop: 2 }}>{pr.headRef}</div>
          </button>
        ))}
      </div>

      <div style={{ flex: 1, padding: 20, overflowY: 'auto' }}>
        {selectedPr == null && (
          <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-faint)' }}>
            Select a pull request to review it.
          </p>
        )}

        {selectedPr != null && (
          <div style={{ maxWidth: 640 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'baseline',
                justifyContent: 'space-between',
                padding: '12px 0',
                borderBottom: '1px solid var(--color-border)'
              }}
            >
              <div>
                <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>
                  #{selectedPr.number} — {selectedPr.title}
                </div>
                <div
                  style={{
                    fontSize: 'var(--text-xs)',
                    color: 'var(--color-text-faint)',
                    fontFamily: 'var(--font-mono)',
                    marginTop: 2
                  }}
                >
                  {selectedPr.headRef} → {selectedPr.baseRef}
                </div>
              </div>
            </div>

            {diffLoading && (
              <p style={{ padding: '10px 0', fontSize: 'var(--text-xs)', color: 'var(--color-text-faint)' }}>
                Loading diff…
              </p>
            )}
            {diffError != null && (
              <p role="alert" style={{ padding: '10px 0', fontSize: 'var(--text-xs)', color: 'var(--color-error)' }}>
                {diffError}
              </p>
            )}
            {!diffLoading &&
              diffError == null &&
              diffFiles.map((f) => (
                <div
                  key={f.filename}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 0',
                    borderBottom: '1px solid var(--color-border)',
                    fontSize: 'var(--text-xs)',
                    fontFamily: 'var(--font-mono)'
                  }}
                >
                  <span style={{ color: 'var(--color-text-muted)' }}>{f.filename}</span>
                  <span>
                    <span style={{ color: 'var(--color-success)' }}>+{f.additions}</span>{' '}
                    <span style={{ color: 'var(--color-error)' }}>-{f.deletions}</span>
                  </span>
                </div>
              ))}

            {experienceLevel === 'new' && (
              <ComprehensionGate
                stage={gateStage}
                question={question}
                selectedChoiceId={selectedChoiceId}
                blockMessage={blockMessage}
                onSelectChoice={setSelectedChoiceId}
                onSubmitAnswer={(): void => {
                  void handleSubmitAnswer()
                }}
                onRetryGeneration={(): void => {
                  void startGate()
                }}
              />
            )}

            {reviewResult != null && (
              <p style={{ padding: '10px 0', fontSize: 'var(--text-xs)', color: 'var(--color-success)' }}>
                {reviewResult === 'approved' ? 'Approved.' : 'Changes requested.'}
              </p>
            )}
            {reviewError != null && (
              <p role="alert" style={{ padding: '10px 0', fontSize: 'var(--text-xs)', color: 'var(--color-error)' }}>
                {reviewError}
              </p>
            )}
            {mergeResult != null && (
              <p style={{ padding: '10px 0', fontSize: 'var(--text-xs)', color: 'var(--color-success)' }}>
                Merged ({mergeResult.slice(0, 8)}).
              </p>
            )}
            {mergeError != null && (
              <p role="alert" style={{ padding: '10px 0', fontSize: 'var(--text-xs)', color: 'var(--color-error)' }}>
                {mergeError}
              </p>
            )}

            <label
              htmlFor="pr-review-comment"
              style={{ display: 'block', paddingTop: 14, fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}
            >
              Review comment (required to request changes)
            </label>
            <textarea
              id="pr-review-comment"
              data-testid="pr-review-comment"
              value={reviewComment}
              onChange={(e): void => setReviewComment(e.target.value)}
              disabled={reviewSubmitting || reviewResult != null}
              rows={3}
              style={{
                width: '100%',
                marginTop: 6,
                padding: '8px 10px',
                fontSize: 'var(--text-sm)',
                resize: 'vertical',
                borderRadius: 'var(--radius-md, 4px)',
                border: '1px solid var(--color-border)',
                background: 'var(--color-bg-subtle)',
                color: 'var(--color-text)'
              }}
            />

            <div style={{ display: 'flex', gap: 10, paddingTop: 14 }}>
              <button
                type="button"
                data-testid="pr-approve-button"
                onClick={handleApproveClick}
                disabled={approveDisabled}
                style={{
                  padding: '7px 16px',
                  fontSize: 'var(--text-sm)',
                  fontWeight: 600,
                  borderRadius: 'var(--radius-md, 4px)',
                  border: 'none',
                  cursor: approveDisabled ? 'not-allowed' : 'pointer',
                  background: approveDisabled ? 'var(--color-border)' : 'var(--color-success)',
                  color: approveDisabled ? 'var(--color-text-faint)' : 'var(--color-on-accent)',
                  opacity: approveDisabled ? 0.6 : 1
                }}
              >
                Approve
              </button>
              <button
                type="button"
                data-testid="pr-request-changes-button"
                onClick={(): void => {
                  void submitReview('REQUEST_CHANGES')
                }}
                // GitHub rejects a "request changes" review that has no comment.
                disabled={requestChangesDisabled}
                style={{
                  padding: '7px 16px',
                  fontSize: 'var(--text-sm)',
                  fontWeight: 600,
                  borderRadius: 'var(--radius-md, 4px)',
                  border: '1px solid var(--color-border)',
                  background: 'transparent',
                  color: 'var(--color-text-muted)',
                  cursor: requestChangesDisabled ? 'not-allowed' : 'pointer'
                }}
              >
                Request changes
              </button>
              <Button
                variant="outline"
                size="sm"
                data-testid="pr-merge-button"
                className="ml-auto"
                loading={mergeSubmitting}
                disabled={mergeResult != null || mergeBlocked}
                title={mergeBlocked ? 'Answer the check first' : undefined}
                onClick={(): void => setConfirmMerge(true)}
              >
                Merge…
              </Button>
              <Dialog open={confirmMerge} onOpenChange={setConfirmMerge}>
                <DialogContent
                  size="sm"
                  title={`Merge #${selectedPr.number} into ${selectedPr.baseRef}?`}
                  footer={
                    <>
                      <Button size="sm" variant="ghost" onClick={(): void => setConfirmMerge(false)}>
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        data-testid="pr-merge-confirm"
                        onClick={(): void => {
                          setConfirmMerge(false)
                          void handleMerge()
                        }}
                      >
                        Merge
                      </Button>
                    </>
                  }
                >
                  <p className="text-sm text-text [overflow-wrap:anywhere]">{selectedPr.title}</p>
                  <p className="mt-2 text-sm text-text-muted">
                    This adds {selectedPr.headRef} to {selectedPr.baseRef} on GitHub. It can’t be undone here.
                  </p>
                </DialogContent>
              </Dialog>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// The gate itself — inline, not a modal. Structure mirrors
// `PRComprehensionGate.stories.tsx`'s `ComprehensionGate`: a 'blocked' stage
// here covers both a wrong answer and a generation failure (the design left
// generation-failure handling open; treating it identically to a wrong
// answer keeps one error-block treatment instead of two).
// ---------------------------------------------------------------------------

function ComprehensionGate({
  stage,
  question,
  selectedChoiceId,
  blockMessage,
  onSelectChoice,
  onSubmitAnswer,
  onRetryGeneration
}: {
  stage: GateStage
  question: PrComprehensionQuestion | null
  selectedChoiceId: string | null
  blockMessage: string | null
  onSelectChoice: (choiceId: string) => void
  onSubmitAnswer: () => void
  onRetryGeneration: () => void
}): React.JSX.Element | null {
  if (stage === 'none') return null

  if (stage === 'generating') {
    return (
      <div style={{ padding: '14px 0', borderBottom: '1px solid var(--color-border)' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 'var(--text-xs)',
            color: 'var(--color-text-faint)'
          }}
        >
          <span
            aria-hidden
            style={{
              width: 10,
              height: 10,
              borderRadius: '50%',
              border: '2px solid var(--color-border)',
              borderTopColor: 'var(--color-running)',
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

  const isBlocked = stage === 'blocked'
  const isCorrect = stage === 'correct'

  // Blocked with no question available at all (a generation failure that
  // never produced one to retry against) — show a manual retry affordance
  // instead of a question UI.
  if (isBlocked && question == null) {
    return (
      <div
        style={{
          padding: '14px 0',
          borderBottom: '1px solid var(--color-border)',
          borderLeft: '3px solid var(--color-error)',
          paddingLeft: 12
        }}
      >
        <div
          style={{
            fontSize: 'var(--text-2xs)',
            fontWeight: 700,
            color: 'var(--color-error)',
            marginBottom: 8
          }}
        >
          Couldn’t prepare a question
        </div>
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-error)' }}>{blockMessage}</div>
        <button
          type="button"
          onClick={onRetryGeneration}
          style={{
            marginTop: 10,
            padding: '5px 14px',
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
            borderRadius: 'var(--radius-md, 4px)',
            border: '1px solid var(--color-accent)',
            background: 'transparent',
            color: 'var(--color-accent)',
            cursor: 'pointer'
          }}
        >
          Try again
        </button>
      </div>
    )
  }

  if (question == null) return null

  return (
    <div
      style={{
        padding: '14px 0',
        borderBottom: '1px solid var(--color-border)',
        borderLeft: isBlocked ? '3px solid var(--color-error)' : '3px solid transparent',
        paddingLeft: isBlocked ? 12 : 0
      }}
    >
      <div
        style={{
          fontSize: 'var(--text-2xs)',
          fontWeight: 700,
          color: isBlocked ? 'var(--color-error)' : 'var(--color-text-faint)',
          marginBottom: 8
        }}
      >
        {isBlocked ? 'Approval is blocked' : 'Quick check before you approve'}
      </div>

      <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text)', marginBottom: 10 }}>{question.prompt}</div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {question.choices.map((c) => {
          const isSelected = selectedChoiceId === c.id
          return (
            <label
              key={c.id}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                fontSize: 'var(--text-xs)',
                padding: '6px 8px',
                borderRadius: 'var(--radius-md, 4px)',
                cursor: isCorrect ? 'default' : 'pointer',
                background: isSelected
                  ? 'color-mix(in srgb, var(--color-accent) 12%, transparent)'
                  : 'transparent',
                color: 'var(--color-text-muted)'
              }}
            >
              <input
                type="radio"
                name={`comprehension-answer-${question.questionId}`}
                checked={isSelected}
                disabled={isCorrect}
                onChange={() => onSelectChoice(c.id)}
                style={{ marginTop: 2 }}
              />
              {c.text}
            </label>
          )
        })}
      </div>

      {isBlocked && (
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-error)', marginTop: 10 }}>{blockMessage}</div>
      )}

      {isCorrect && (
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-success)', marginTop: 10 }}>
          Correct — Approve is unlocked.
        </div>
      )}

      {!isCorrect && (
        <button
          type="button"
          disabled={selectedChoiceId == null}
          onClick={onSubmitAnswer}
          style={{
            marginTop: 10,
            padding: '5px 14px',
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
            borderRadius: 'var(--radius-md, 4px)',
            border: '1px solid var(--color-accent)',
            background: 'transparent',
            color: selectedChoiceId != null ? 'var(--color-accent)' : 'var(--color-text-faint)',
            cursor: selectedChoiceId != null ? 'pointer' : 'not-allowed',
            opacity: selectedChoiceId != null ? 1 : 0.6
          }}
        >
          Submit answer
        </button>
      )}
    </div>
  )
}
