import * as React from 'react'
import type { QuizQuestion } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { StateLabel } from '@components/ui/StateLabel'
import { Textarea } from '@components/ui/Textarea'
import { errorReason } from '@renderer/lib/error-reason'

interface Result {
  right: boolean
  /** What the AI said about a written answer. */
  note?: string
  /** The answer couldn't be graded, so the learner compares it with this one. */
  compareWith?: string
}

const passes = (grade: string): boolean => /^[ABC]/i.test(grade.trim())

async function check(question: QuizQuestion, answer: string): Promise<Result> {
  if (question.questionType === 'multiple-choice') return { right: answer === question.correctOptionId }
  try {
    const { ok, grade, message } = await window.shopfloor.lessonContent.gradeOpenEnded(question.id, answer)
    if (ok && grade != null) return { right: passes(grade.grade), note: grade.rationale }
    return { right: false, note: message, compareWith: question.expectedAnswer ?? '' }
  } catch (err) {
    return { right: false, note: errorReason(err, 'The answer could not be graded.'), compareWith: question.expectedAnswer ?? '' }
  }
}

export interface LessonQuizProps {
  questions: QuizQuestion[]
  /** Called once every answer is right. */
  onPassed: () => void
}

export function LessonQuiz({ questions, onPassed }: LessonQuizProps): React.JSX.Element {
  const id = React.useId()
  const [answers, setAnswers] = React.useState<Record<string, string | undefined>>({})
  const [results, setResults] = React.useState<Record<string, Result | undefined>>({})
  const [checking, setChecking] = React.useState(false)

  const answerOf = (q: QuizQuestion): string => answers[q.id]?.trim() ?? ''
  const allRight = questions.every((q) => results[q.id]?.right)

  function answer(question: QuizQuestion, value: string): void {
    setAnswers((a) => ({ ...a, [question.id]: value }))
    setResults((r) => ({ ...r, [question.id]: undefined }))
  }

  function show(next: Record<string, Result | undefined>): void {
    setResults(next)
    if (questions.every((q) => next[q.id]?.right)) onPassed()
  }

  async function checkAll(): Promise<void> {
    setChecking(true)
    // A right answer stays right, so it isn't sent off again
    const checked = await Promise.all(questions.map(async (q) => [q.id, results[q.id]?.right ? results[q.id] : await check(q, answerOf(q))] as const))
    setChecking(false)
    show(Object.fromEntries(checked))
  }

  return (
    <div className="flex flex-col gap-6 border-t border-border pt-4">
      {questions.map((question, i) => {
        const result = results[question.id]
        const locked = checking || result?.right === true
        return (
          <fieldset key={question.id} disabled={locked} className="flex min-w-0 flex-col gap-2 text-sm text-text">
            <legend className="mb-2 font-medium">{question.prompt}</legend>
            {question.questionType === 'multiple-choice' ? (
              (question.options ?? []).map((option) => (
                <label key={option.id} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={`${id}-${i}`}
                    checked={answers[question.id] === option.id}
                    onChange={() => answer(question, option.id)}
                  />
                  {option.text}
                </label>
              ))
            ) : (
              <Textarea aria-label={question.prompt} value={answers[question.id] ?? ''} onChange={(e) => answer(question, e.target.value)} />
            )}
            {result != null && (
              <div role="status" className="flex flex-col items-start gap-2">
                {result.compareWith == null && (
                  <StateLabel state={result.right ? 'done' : 'failed'}>{result.right ? 'Right' : 'Not right yet'}</StateLabel>
                )}
                {result.note != null && <p className="text-text-muted">{result.note}</p>}
                {result.compareWith != null && (
                  <>
                    <p><span className="text-text-muted">Expected answer: </span>{result.compareWith}</p>
                    <Button size="sm" variant="outline" onClick={() => show({ ...results, [question.id]: { right: true } })}>
                      Mine says the same
                    </Button>
                  </>
                )}
              </div>
            )}
          </fieldset>
        )
      })}
      {!allRight && (
        <Button className="self-start" loading={checking} disabled={checking || questions.some((q) => answerOf(q) === '')} onClick={() => void checkAll()}>
          Check answers
        </Button>
      )}
    </div>
  )
}
