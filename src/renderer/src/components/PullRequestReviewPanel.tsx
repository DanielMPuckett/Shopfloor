import * as React from 'react'
import type {
  ExperienceLevel,
  GithubPullRequestFile,
  GithubPullRequestSummary,
  PrComprehensionQuestion
} from '@shared/ipc-types'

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
}

export function PullRequestReviewPanel({ projectPath }: PullRequestReviewPanelProps): React.JSX.Element {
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
        setListError(err instanceof Error ? err.message : 'Failed to load pull requests')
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

  const requestChangesDisabled = reviewSubmitting || reviewResult != null || reviewComment.trim() === ''
  const approveDisabled =
    reviewSubmitting ||
    reviewResult != null ||
    (experienceLevel === 'new' && (gateStage === 'generating' || gateStage === 'asking' || gateStage === 'blocked'))

  return (
    <div style={{ display: 'flex', height: '100%', color: 'var(--color-text, #e9ece7)' }}>
      <div
        style={{
          width: 260,
          borderRight: '1px solid var(--color-border, #414b4f)',
          overflowY: 'auto',
          padding: '12px 0'
        }}
      >
        <div
          style={{
            padding: '0 14px 10px',
            fontSize: 10.5,
            fontWeight: 700,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: 'var(--color-text-faint, #9eabaf)'
          }}
        >
          Open pull requests
        </div>
        {listLoading && (
          <p style={{ padding: '0 14px', fontSize: 12.5, color: 'var(--color-text-faint, #9eabaf)' }}>Loading…</p>
        )}
        {listError != null && (
          <p role="alert" style={{ padding: '0 14px', fontSize: 12.5, color: 'var(--color-error, #e4572e)' }}>
            {listError}
          </p>
        )}
        {!listLoading && listError == null && prs.length === 0 && (
          <p style={{ padding: '0 14px', fontSize: 12.5, color: 'var(--color-text-faint, #9eabaf)' }}>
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
              background: pr.number === selectedNumber ? 'var(--color-bg-subtle, #262c2f)' : 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--color-text, #e9ece7)'
            }}
          >
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>#{pr.number} {pr.title}</div>
            <div style={{ fontSize: 11, color: 'var(--color-text-faint, #9eabaf)', marginTop: 2 }}>{pr.headRef}</div>
          </button>
        ))}
      </div>

      <div style={{ flex: 1, padding: 20, overflowY: 'auto' }}>
        {selectedPr == null && (
          <p style={{ fontSize: 13, color: 'var(--color-text-faint, #9eabaf)' }}>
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
                borderBottom: '1px solid var(--color-border, #414b4f)'
              }}
            >
              <div>
                <div style={{ fontSize: 14, fontWeight: 600 }}>
                  #{selectedPr.number} — {selectedPr.title}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--color-text-faint, #9eabaf)',
                    fontFamily: 'var(--font-mono, monospace)',
                    marginTop: 2
                  }}
                >
                  {selectedPr.headRef} → {selectedPr.baseRef}
                </div>
              </div>
            </div>

            {diffLoading && (
              <p style={{ padding: '10px 0', fontSize: 12.5, color: 'var(--color-text-faint, #9eabaf)' }}>
                Loading diff…
              </p>
            )}
            {diffError != null && (
              <p role="alert" style={{ padding: '10px 0', fontSize: 12.5, color: 'var(--color-error, #e4572e)' }}>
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
                    borderBottom: '1px solid var(--color-border, #414b4f)',
                    fontSize: 12.5,
                    fontFamily: 'var(--font-mono, monospace)'
                  }}
                >
                  <span style={{ color: 'var(--color-text-muted, #9eabaf)' }}>{f.filename}</span>
                  <span>
                    <span style={{ color: 'var(--color-success, #4fb3a9)' }}>+{f.additions}</span>{' '}
                    <span style={{ color: 'var(--color-error, #e4572e)' }}>-{f.deletions}</span>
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
              <p style={{ padding: '10px 0', fontSize: 12.5, color: 'var(--color-success, #4fb3a9)' }}>
                {reviewResult === 'approved' ? 'Approved.' : 'Changes requested.'}
              </p>
            )}
            {reviewError != null && (
              <p role="alert" style={{ padding: '10px 0', fontSize: 12.5, color: 'var(--color-error, #e4572e)' }}>
                {reviewError}
              </p>
            )}
            {mergeResult != null && (
              <p style={{ padding: '10px 0', fontSize: 12.5, color: 'var(--color-success, #4fb3a9)' }}>
                Merged ({mergeResult.slice(0, 8)}).
              </p>
            )}
            {mergeError != null && (
              <p role="alert" style={{ padding: '10px 0', fontSize: 12.5, color: 'var(--color-error, #e4572e)' }}>
                {mergeError}
              </p>
            )}

            <label
              htmlFor="pr-review-comment"
              style={{ display: 'block', paddingTop: 14, fontSize: 12.5, color: 'var(--color-text-muted, #9eabaf)' }}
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
                fontSize: 13,
                resize: 'vertical',
                borderRadius: 'var(--radius-md, 4px)',
                border: '1px solid var(--color-border, #414b4f)',
                background: 'var(--color-bg-subtle, #262c2f)',
                color: 'var(--color-text, #e9ece7)'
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
                  fontSize: 13,
                  fontWeight: 600,
                  borderRadius: 'var(--radius-md, 4px)',
                  border: '1px solid var(--color-border, #414b4f)',
                  background: 'transparent',
                  color: 'var(--color-text-muted, #9eabaf)',
                  cursor: requestChangesDisabled ? 'not-allowed' : 'pointer'
                }}
              >
                Request changes
              </button>
              <button
                type="button"
                data-testid="pr-merge-button"
                onClick={(): void => {
                  void handleMerge()
                }}
                disabled={mergeSubmitting || mergeResult != null}
                style={{
                  padding: '7px 16px',
                  fontSize: 13,
                  fontWeight: 600,
                  borderRadius: 'var(--radius-md, 4px)',
                  border: '1px solid var(--color-accent, #5aa9e6)',
                  background: 'transparent',
                  color: 'var(--color-accent, #5aa9e6)',
                  cursor: mergeSubmitting || mergeResult != null ? 'not-allowed' : 'pointer',
                  opacity: mergeSubmitting || mergeResult != null ? 0.6 : 1
                }}
              >
                {mergeSubmitting ? 'Merging…' : 'Merge'}
              </button>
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
      <div style={{ padding: '14px 0', borderBottom: '1px solid var(--color-border, #414b4f)' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 12.5,
            color: 'var(--color-text-faint, #9eabaf)'
          }}
        >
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
          borderBottom: '1px solid var(--color-border, #414b4f)',
          borderLeft: '3px solid var(--color-error, #e4572e)',
          paddingLeft: 12
        }}
      >
        <div
          style={{
            fontSize: 10.5,
            fontWeight: 700,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: 'var(--color-error, #e4572e)',
            marginBottom: 8
          }}
        >
          Not quite — try again
        </div>
        <div style={{ fontSize: 12, color: 'var(--color-error, #e4572e)' }}>{blockMessage}</div>
        <button
          type="button"
          onClick={onRetryGeneration}
          style={{
            marginTop: 10,
            padding: '5px 14px',
            fontSize: 12,
            fontWeight: 600,
            borderRadius: 'var(--radius-md, 4px)',
            border: '1px solid var(--color-accent, #5aa9e6)',
            background: 'transparent',
            color: 'var(--color-accent, #5aa9e6)',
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
        borderBottom: '1px solid var(--color-border, #414b4f)',
        borderLeft: isBlocked ? '3px solid var(--color-error, #e4572e)' : '3px solid transparent',
        paddingLeft: isBlocked ? 12 : 0
      }}
    >
      <div
        style={{
          fontSize: 10.5,
          fontWeight: 700,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: isBlocked ? 'var(--color-error, #e4572e)' : 'var(--color-text-faint, #9eabaf)',
          marginBottom: 8
        }}
      >
        {isBlocked ? 'Not quite — try again' : 'Quick check before you approve'}
      </div>

      <div style={{ fontSize: 13.5, color: 'var(--color-text, #e9ece7)', marginBottom: 10 }}>{question.prompt}</div>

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
                fontSize: 12.5,
                padding: '6px 8px',
                borderRadius: 'var(--radius-md, 4px)',
                cursor: isCorrect ? 'default' : 'pointer',
                background: isSelected
                  ? 'color-mix(in srgb, var(--color-accent, #5aa9e6) 12%, transparent)'
                  : 'transparent',
                color: 'var(--color-text-muted, #9eabaf)'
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
        <div style={{ fontSize: 12, color: 'var(--color-error, #e4572e)', marginTop: 10 }}>{blockMessage}</div>
      )}

      {isCorrect && (
        <div style={{ fontSize: 12, color: 'var(--color-success, #4fb3a9)', marginTop: 10 }}>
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
            fontSize: 12,
            fontWeight: 600,
            borderRadius: 'var(--radius-md, 4px)',
            border: '1px solid var(--color-accent, #5aa9e6)',
            background: 'transparent',
            color: selectedChoiceId != null ? 'var(--color-accent, #5aa9e6)' : 'var(--color-text-faint, #9eabaf)',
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
