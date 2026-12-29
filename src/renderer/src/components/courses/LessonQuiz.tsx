import * as React from 'react'
import { Button } from '@components/ui/Button'
import { StateLabel } from '@components/ui/StateLabel'
import { Textarea } from '@components/ui/Textarea'
import { errorReason } from '@renderer/lib/error-reason'
import type { QuizQuestion } from '@shared/ipc-types'

type Result =
  | { kind: 'right' | 'wrong'; note?: string }
  /** No model could grade it, so the learner compares it with the expected answer. */
  | { kind: 'compare'; note: string }

/** An open answer passes with a C or better. */
const PASSING_GRADES = new Set(['A', 'B', 'C'])

async function grade(question: QuizQuestion, answer: string): Promise<Result> {
  if (question.questionType === 'multiple-choice') {
    return { kind: answer === question.correctOptionId ? 'right' : 'wrong' }
  }
  try {
    const graded = await window.shopfloor.lessonContent.gradeOpenEnded(question.id, answer)
    if (graded.ok && graded.grade != null) {
      return { kind: PASSING_GRADES.has(graded.grade.grade) ? 'right' : 'wrong', note: graded.grade.rationale }
    }
    return { kind: 'compare', note: graded.message ?? 'No model could grade this.' }
  } catch (err) {
    return { kind: 'compare', note: errorReason(err, 'No model could grade this.') }
  }
}

export function LessonQuiz({ questions, onPassed }: { questions: QuizQuestion[]; onPassed: () => void }): React.JSX.Element {
  const [answers, setAnswers] = React.useState<Record<string, string>>({})
  const [results, setResults] = React.useState<Record<string, Result>>({})
  const [checking, setChecking] = React.useState(false)

  const answered = questions.every((q) => (answers[q.id] ?? '').trim() !== '')

  function finish(next: Record<string, Result>): void {
    setResults(next)
    if (questions.every((q) => next[q.id]?.kind === 'right')) onPassed()
  }

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    setChecking(true)
    const graded = await Promise.all(questions.map(async (q) => [q.id, await grade(q, answers[q.id] ?? '')] as const))
    setChecking(false)
    finish(Object.fromEntries(graded))
  }

  function answer(id: string, value: string): void {
    setAnswers((prev) => ({ ...prev, [id]: value }))
    setResults((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => key !== id)))
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      {questions.map((q) => {
        const result = results[q.id]
        return (
          <fieldset key={q.id} className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold text-text">{q.prompt}</legend>
            {q.questionType === 'multiple-choice' ? (
              q.options?.map((option) => (
                <label key={option.id} className="flex items-center gap-2 text-sm text-text">
                  <input
                    type="radio"
                    name={q.id}
                    checked={answers[q.id] === option.id}
                    onChange={() => answer(q.id, option.id)}
                  />
                  {option.text}
                </label>
              ))
            ) : (
              <Textarea aria-label={q.prompt} value={answers[q.id] ?? ''} onChange={(e) => answer(q.id, e.target.value)} />
            )}
            <div role="status" className="flex flex-col items-start gap-1 text-sm">
              {result?.kind === 'right' && <StateLabel state="done">Correct</StateLabel>}
              {result?.kind === 'wrong' && <StateLabel state="failed">Not yet</StateLabel>}
              {result?.note != null && <p className="text-text-muted">{result.note}</p>}
              {result?.kind === 'compare' && (
                <>
                  <p className="text-text">Expected: {q.expectedAnswer}</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => finish({ ...results, [q.id]: { kind: 'right' } })}
                  >
                    My answer matches
                  </Button>
                </>
              )}
            </div>
          </fieldset>
        )
      })}
      <Button type="submit" size="sm" className="self-start" loading={checking} disabled={!answered}>
        Check answers
      </Button>
    </form>
  )
}
