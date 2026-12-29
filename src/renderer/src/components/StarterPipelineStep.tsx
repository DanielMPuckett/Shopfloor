import * as React from 'react'
import type { StarterPipeline } from '@shared/starter-pipelines'
import { Button } from './ui/Button'
import { Input } from './ui/Input'
import { StateLabel } from './ui/StateLabel'
import { FieldRow } from './pipeline/FieldRow'
import { ModelPicker } from './pipeline/ModelPicker'

export type StarterKind = StarterPipeline['kind']

export interface StarterChoice {
  kind: StarterKind
  model: string
  testCommand: string
}

const KINDS: Array<{ kind: StarterKind; label: string; description: string }> = [
  { kind: 'write-and-test', label: 'Write and test', description: 'An agent does the task, and tries again while the tests fail' },
  { kind: 'write-and-review', label: 'Write and review', description: 'An agent does the task, a second one checks it, then you approve' },
  { kind: 'empty', label: 'Empty', description: 'You add the steps' }
]

/** The pipeline to set up, or null while something is still missing. */
export function toStarterPipeline({ kind, model, testCommand }: StarterChoice): StarterPipeline | null {
  if (kind === 'empty') return { kind }
  if (model.trim() === '') return null
  if (kind === 'write-and-review') return { kind, model: model.trim() }
  return testCommand.trim() === '' ? null : { kind, model: model.trim(), testCommand: testCommand.trim() }
}

type Readiness = 'checking' | 'ready' | 'not-ready'

/** Whether the AI tool behind a model can be used right now. */
async function isReady(model: string): Promise<boolean> {
  const groups = await window.shopfloor.providers.listEvaluationModels()
  if (groups.some((g) => g.models.some((m) => m.id === model))) return true
  // Ollama can only run what is installed. The others accept more models than they list.
  const provider = model.split('/')[0]
  return provider !== 'ollama' && groups.some((g) => g.id === provider)
}

function ToolState({ model, onRetry }: { model: string; onRetry: () => void }): React.JSX.Element {
  const [readiness, setReadiness] = React.useState<Readiness>('checking')

  React.useEffect(() => {
    let current = true
    setReadiness('checking')
    const check = setTimeout(() => {
      isReady(model).then(
        (ready) => { if (current) setReadiness(ready ? 'ready' : 'not-ready') },
        () => { if (current) setReadiness('not-ready') }
      )
    }, 300)
    return () => {
      current = false
      clearTimeout(check)
    }
  }, [model])

  return (
    <div className="mb-4 flex items-center gap-3 text-sm" aria-live="polite">
      {readiness === 'checking' && <StateLabel state="running">Checking</StateLabel>}
      {readiness === 'ready' && <StateLabel state="done">Ready</StateLabel>}
      {readiness === 'not-ready' && (
        <>
          <StateLabel state="needs-you">
            {model.startsWith('ollama/') ? 'Ollama isn’t running, or doesn’t have this model' : 'Not set up yet. You can do that in Settings.'}
          </StateLabel>
          <Button size="sm" variant="ghost" onClick={onRetry}>Check again</Button>
        </>
      )}
    </div>
  )
}

export function StarterPipelineStep({ choice, onChange }: { choice: StarterChoice; onChange: (choice: StarterChoice) => void }): React.JSX.Element {
  const [attempt, setAttempt] = React.useState(0)
  const [checked, setChecked] = React.useState(false)
  const latest = React.useRef({ choice, onChange })
  latest.current = { choice, onChange }

  // Which tools are there is only looked at now and then, so look again before offering models.
  React.useEffect(() => {
    let current = true
    void window.shopfloor.providers
      .pingAll()
      .then(() => window.shopfloor.providers.listEvaluationModels())
      .catch(() => [])
      .then((groups) => {
        if (!current) return
        setChecked(true)
        const { choice: now, onChange: change } = latest.current
        const first = groups[0]?.models[0]?.id
        if (now.model === '' && first != null) change({ ...now, model: first })
      })
    return () => {
      current = false
    }
  }, [attempt])

  const checkAgain = (): void => {
    setChecked(false)
    setAttempt((n) => n + 1)
  }

  return (
    <div>
      <fieldset className="mb-5">
        <legend className="mb-2 text-sm font-medium">Pipeline</legend>
        <div className="divide-y divide-border">
          {KINDS.map(({ kind, label, description }) => (
            <label key={kind} className="flex cursor-pointer items-start gap-3 py-2.5">
              <input
                type="radio"
                name="starter-pipeline"
                aria-label={label}
                checked={choice.kind === kind}
                onChange={() => onChange({ ...choice, kind })}
                className="mt-1 accent-accent"
              />
              <span>
                <span className="block text-sm font-medium">{label}</span>
                <span className="block text-xs text-text-muted">{description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {choice.kind !== 'empty' && !checked && (
        <StateLabel state="running" className="mb-4 text-sm">Looking for AI tools</StateLabel>
      )}
      {choice.kind !== 'empty' && checked && (
        <>
          <FieldRow label="Model" group>
            <ModelPicker value={choice.model} onChange={(model) => onChange({ ...choice, model })} />
          </FieldRow>
          {choice.model.trim() !== '' && (
            <ToolState model={choice.model.trim()} onRetry={checkAgain} />
          )}
          {choice.model.trim() === '' && (
            <div className="mb-4 flex items-center gap-3 text-sm">
              <StateLabel state="needs-you">Choose a model</StateLabel>
              <Button size="sm" variant="ghost" onClick={checkAgain}>Check again</Button>
            </div>
          )}
        </>
      )}
      {choice.kind === 'write-and-test' && (
        <FieldRow label="Test command">
          <Input
            value={choice.testCommand}
            placeholder="npm test"
            onChange={(e) => onChange({ ...choice, testCommand: e.target.value })}
          />
        </FieldRow>
      )}
    </div>
  )
}
