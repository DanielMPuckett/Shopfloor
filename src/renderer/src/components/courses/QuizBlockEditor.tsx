import * as React from 'react'
import { Plus, X } from 'lucide-react'
import type { QuizOption, QuizQuestionInput, QuizQuestionType } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { Select } from '@components/ui/Select'
import { Textarea } from '@components/ui/Textarea'

const TYPES: Array<{ value: QuizQuestionType; label: string }> = [
  { value: 'multiple-choice', label: 'Multiple choice' },
  { value: 'open-ended', label: 'Written answer' }
]

export function newQuestion(questionType: QuizQuestionType = 'multiple-choice', prompt = ''): QuizQuestionInput {
  if (questionType === 'open-ended') return { questionType, prompt, expectedAnswer: '' }
  const options = [crypto.randomUUID(), crypto.randomUUID()].map((id) => ({ id, text: '' }))
  return { questionType, prompt, options, correctOptionId: options[0].id }
}

function Options({ question, name, onChange }: { question: QuizQuestionInput; name: string; onChange: (q: QuizQuestionInput) => void }): React.JSX.Element {
  const group = React.useId()
  const options = question.options ?? []
  function setOptions(next: QuizOption[]): void {
    // One of the answers is always the right one, or nobody could pass
    const correct = next.some((o) => o.id === question.correctOptionId) ? question.correctOptionId : next.at(0)?.id
    onChange({ ...question, options: next, correctOptionId: correct })
  }
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="sr-only">Answers</legend>
      {options.map((option, i) => (
        <div key={option.id} className="flex items-center gap-2">
          <input
            type="radio"
            name={group}
            aria-label={`Answer ${i + 1} of ${name} is right`}
            title="Right answer"
            checked={option.id === question.correctOptionId}
            onChange={() => onChange({ ...question, correctOptionId: option.id })}
          />
          <div className="flex-1">
            <Input
              aria-label={`Answer ${i + 1} of ${name}`}
              placeholder={`Answer ${i + 1}`}
              value={option.text}
              onChange={(e) => setOptions(options.map((o) => (o === option ? { ...o, text: e.target.value } : o)))}
            />
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove answer ${i + 1} of ${name}`}
            disabled={options.length <= 2}
            onClick={() => setOptions(options.filter((o) => o !== option))}
          >
            <X size={14} />
          </Button>
        </div>
      ))}
      <Button
        variant="ghost"
        size="sm"
        className="self-start"
        leftIcon={<Plus size={14} />}
        onClick={() => setOptions([...options, { id: crypto.randomUUID(), text: '' }])}
      >
        Add answer
      </Button>
    </fieldset>
  )
}

export interface QuizBlockEditorProps {
  questions: QuizQuestionInput[]
  onChange: (questions: QuizQuestionInput[]) => void
}

export function QuizBlockEditor({ questions, onChange }: QuizBlockEditorProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-5">
      {questions.map((question, i) => {
        const name = `question ${i + 1}`
        const set = (next: QuizQuestionInput): void => onChange(questions.map((q, at) => (at === i ? next : q)))
        return (
          <div key={i} role="group" aria-label={`Question ${i + 1}`} className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <span className="flex-1 text-sm font-medium text-text">Question {i + 1}</span>
              <Select
                className="w-44"
                ariaLabel={`Kind of ${name}`}
                value={question.questionType}
                options={TYPES}
                onValueChange={(type) => {
                  if (type !== question.questionType) set(newQuestion(type as QuizQuestionType, question.prompt))
                }}
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${name}`}
                onClick={() => onChange(questions.filter((_, at) => at !== i))}
              >
                <X size={14} />
              </Button>
            </div>
            <Input
              aria-label={`Text of ${name}`}
              placeholder="Question"
              value={question.prompt}
              onChange={(e) => set({ ...question, prompt: e.target.value })}
            />
            {question.questionType === 'multiple-choice' ? (
              <Options question={question} name={name} onChange={set} />
            ) : (
              <Textarea
                aria-label={`Expected answer to ${name}`}
                placeholder="Expected answer"
                value={question.expectedAnswer ?? ''}
                onChange={(e) => set({ ...question, expectedAnswer: e.target.value })}
              />
            )}
          </div>
        )
      })}
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        leftIcon={<Plus size={14} />}
        onClick={() => onChange([...questions, newQuestion()])}
      >
        Add question
      </Button>
    </div>
  )
}
