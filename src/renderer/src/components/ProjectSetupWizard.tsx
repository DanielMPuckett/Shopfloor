import * as React from 'react'
import { cn } from '@renderer/lib/utils'
import { Button } from '@components/ui/Button'
import type { ExperienceLevel } from '@shared/ipc-types'
import type { ProjectFacts, ProjectSetup } from '@shared/starter-pipelines'
import { StarterPipelineStep, toStarterPipeline, type StarterChoice } from './StarterPipelineStep'

export type WizardConfig = ProjectSetup

export interface ProjectSetupWizardProps {
  open: boolean
  projectPath: string
  /** What is already known about the project, to start from fitting answers. */
  facts?: ProjectFacts
  onComplete: (config: WizardConfig) => void
  onCancel: () => void
}

// The wizard's steps, in order. 'experience' is only included when the
// developer hasn't answered the onboarding question yet (see M2-05) — once
// answered, it's simply not part of the sequence on later add-project flows.
type StepKind = 'experience' | 'name' | 'worktrees' | 'output' | 'pipeline'

const OUTPUT_MODE_LABELS: Record<WizardConfig['outputMode'], string> = {
  pr: 'Pull Request',
  branch: 'Branch',
  local: 'Local only'
}

const OUTPUT_MODE_DESCRIPTIONS: Record<WizardConfig['outputMode'], string> = {
  pr: 'Agents open pull requests for each task',
  branch: 'Agents push to a branch; you decide when to PR',
  local: 'Changes stay local — no remote pushes'
}

// Wording copied verbatim from the approved design
// (src/stories/OnboardingStep.stories.tsx) — do not reword without a design
// pass, see M2-05's design doc for why these three (and not four) tiers.
export const EXPERIENCE_LEVELS: Array<{
  value: ExperienceLevel
  label: string
  description: string
}> = [
  {
    value: 'new',
    label: 'New to this',
    description: "We'll explain what's happening as you go."
  },
  {
    value: 'familiar',
    label: 'Used similar tools before',
    description: 'Light explanations — a nudge when it matters.'
  },
  {
    value: 'regular',
    label: 'Build pipelines regularly',
    description: 'Straight to the point, no hand-holding.'
  }
]

// Middle tier — the documented, designed default for Skip (see M2-05 design
// doc: defaulting to either extreme risks over/under-explaining).
export const EXPERIENCE_SKIP_DEFAULT: ExperienceLevel = 'familiar'

interface ExperienceStepProps {
  onSelect: (level: ExperienceLevel) => void
  onSkip: () => void
}

function ExperienceStep({ onSelect, onSkip }: ExperienceStepProps): React.JSX.Element {
  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-medium">How familiar are you with agent pipelines?</p>
        <p className="text-xs mt-1" style={{ color: 'var(--color-text-muted)' }}>
          This just sets how much Shopfloor explains things going forward — you can change your
          mind later.
        </p>
      </div>

      <div className="space-y-2">
        {EXPERIENCE_LEVELS.map((level) => (
          <label
            key={level.value}
            className={cn(
              'flex items-start gap-3 rounded-md px-3 py-2.5 cursor-pointer',
              'border transition-colors border-border hover:bg-bg-subtle'
            )}
          >
            <input
              type="radio"
              name="experience-level"
              value={level.value}
              checked={false}
              onChange={() => onSelect(level.value)}
              className="mt-0.5 accent-accent"
            />
            <div>
              <div className="text-sm font-medium">{level.label}</div>
              <div className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                {level.description}
              </div>
            </div>
          </label>
        ))}
      </div>

      <div
        className="flex items-center justify-between pt-2 border-t"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <Button variant="ghost" size="sm" onClick={onSkip}>
          Skip
        </Button>
        <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
          Same as picking &ldquo;Used similar tools before&rdquo;
        </p>
      </div>
    </div>
  )
}

export function ProjectSetupWizard({
  open,
  projectPath,
  facts,
  onComplete,
  onCancel
}: ProjectSetupWizardProps): React.JSX.Element | null {
  const dirName = projectPath.split(/[\\/]/).filter(Boolean).pop() ?? 'my-project'

  // undefined = still checking whether the experience question has already
  // been answered; true/false once known. Deliberately only resolved once
  // per open — selecting/skipping during this flow must not change which
  // steps are in play mid-flow.
  const [needsExperienceStep, setNeedsExperienceStep] = React.useState<boolean | undefined>(
    undefined
  )
  const [stepIndex, setStepIndex] = React.useState(0)
  const [name, setName] = React.useState(dirName)
  const [maxWorktrees, setMaxWorktrees] = React.useState(3)
  const [outputMode, setOutputMode] = React.useState<WizardConfig['outputMode']>('branch')

  const [starter, setStarter] = React.useState<StarterChoice>({ kind: 'write-and-review', model: '', testCommand: '' })
  const firstOutputMode = facts?.hasRemote === false ? 'local' : 'branch'
  const testCommand = facts?.testCommand ?? ''

  // Reset when opened, and check (once) whether the experience-level question
  // still needs to be asked.
  React.useEffect(() => {
    if (!open) return
    setStepIndex(0)
    setName(dirName)
    setMaxWorktrees(3)
    setOutputMode(firstOutputMode)
    // Testing makes sense only where there are tests.
    setStarter({ kind: testCommand !== '' ? 'write-and-test' : 'write-and-review', model: '', testCommand })
    setNeedsExperienceStep(undefined)

    let cancelled = false
    void window.shopfloor.settings.getExperienceLevel().then((level) => {
      if (!cancelled) setNeedsExperienceStep(level === null)
    })
    return () => {
      cancelled = true
    }
  }, [open, dirName, firstOutputMode, testCommand])

  const steps = React.useMemo<StepKind[]>(() => {
    if (needsExperienceStep === undefined) return []
    return needsExperienceStep
      ? ['experience', 'name', 'worktrees', 'output', 'pipeline']
      : ['name', 'worktrees', 'output', 'pipeline']
  }, [needsExperienceStep])

  if (!open || steps.length === 0) return null

  const currentStep = steps[stepIndex]
  const isFirstStep = stepIndex === 0
  const isLastStep = stepIndex === steps.length - 1

  function recordExperience(level: ExperienceLevel): void {
    // Stored once, globally — not re-asked on later add-project flows. See
    // M2-05: this is a property of the developer, not of any one project.
    void window.shopfloor.settings.setExperienceLevel(level)
  }

  function handleExperienceSelect(level: ExperienceLevel): void {
    recordExperience(level)
    setStepIndex((s) => s + 1)
  }

  function handleExperienceSkip(): void {
    recordExperience(EXPERIENCE_SKIP_DEFAULT)
    setStepIndex((s) => s + 1)
  }

  function handleNext(): void {
    if (!isLastStep) setStepIndex((s) => s + 1)
    else handleFinish()
  }

  function handleBack(): void {
    if (!isFirstStep) setStepIndex((s) => s - 1)
  }

  function handleFinish(): void {
    if (pipeline == null) return
    onComplete({ name: name.trim() || dirName, maxWorktrees, outputMode, pipeline })
  }

  const pipeline = toStarterPipeline(starter)
  const canAdvance = currentStep === 'name' ? name.trim().length > 0 : currentStep === 'pipeline' ? pipeline != null : true

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center"
      style={{ backgroundColor: 'var(--color-bg)' }}
      role="region"
      aria-label="Set up project"
    >
      <div
        className={cn('w-full max-w-md rounded-lg', 'animate-in fade-in-0')}
        style={{
          backgroundColor: 'var(--color-bg)',
          border: '1px solid var(--color-border)',
          color: 'var(--color-text)'
        }}
      >
        {/* Header */}
        <div
          className="px-6 py-4 border-b"
          style={{ borderColor: 'var(--color-border)' }}
        >
          <h2 className="text-base font-semibold">Set up project</h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-muted)' }}>
            Step {stepIndex + 1} of {steps.length}
          </p>
        </div>

        {/* Step progress */}
        <div className="flex gap-1.5 px-6 pt-4">
          {steps.map((_, i) => (
            <div
              key={i}
              className="h-1 flex-1 rounded-full transition-colors"
              style={{
                backgroundColor: i <= stepIndex ? 'var(--color-accent)' : 'var(--color-border)'
              }}
            />
          ))}
        </div>

        {/* Body */}
        <div className="px-6 py-5 min-h-[160px]">
          {currentStep === 'experience' && (
            <ExperienceStep onSelect={handleExperienceSelect} onSkip={handleExperienceSkip} />
          )}

          {currentStep === 'name' && (
            <div className="space-y-3">
              <label htmlFor="wizard-name" className="block text-sm font-medium">
                Project name
              </label>
              <input
                id="wizard-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={cn(
                  'w-full rounded-md px-3 py-2 text-sm',
                  'border focus:outline-none focus:ring-2 focus:ring-running'
                )}
                style={{
                  backgroundColor: 'var(--color-bg-subtle)',
                  borderColor: 'var(--color-border)',
                  color: 'var(--color-text)'
                }}
                autoFocus
                placeholder={dirName}
              />
              <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                How this project is displayed in the sidebar.
              </p>
            </div>
          )}

          {currentStep === 'worktrees' && (
            <div className="space-y-3">
              <label htmlFor="wizard-worktrees" className="block text-sm font-medium">
                Max concurrent worktrees
              </label>
              <input
                id="wizard-worktrees"
                type="number"
                min={1}
                max={20}
                value={maxWorktrees}
                onChange={(e) => setMaxWorktrees(Math.max(1, parseInt(e.target.value, 10) || 1))}
                className={cn(
                  'w-full rounded-md px-3 py-2 text-sm',
                  'border focus:outline-none focus:ring-2 focus:ring-running'
                )}
                style={{
                  backgroundColor: 'var(--color-bg-subtle)',
                  borderColor: 'var(--color-border)',
                  color: 'var(--color-text)'
                }}
                autoFocus
              />
              <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                How many agent tasks can run in parallel. Start with 3 and tune as needed.
              </p>
            </div>
          )}

          {currentStep === 'output' && (
            <div className="space-y-3">
              <p className="text-sm font-medium">Output mode</p>
              <div className="space-y-2">
                {(['pr', 'branch', 'local'] as WizardConfig['outputMode'][]).map((mode) => (
                  <label
                    key={mode}
                    className={cn(
                      'flex items-start gap-3 rounded-md px-3 py-2.5 cursor-pointer',
                      'border transition-colors',
                      outputMode === mode
                        ? 'border-accent bg-accent-subtle'
                        : 'border-border hover:bg-bg-subtle'
                    )}
                  >
                    <input
                      type="radio"
                      name="output-mode"
                      value={mode}
                      checked={outputMode === mode}
                      onChange={() => setOutputMode(mode)}
                      className="mt-0.5 accent-accent"
                    />
                    <div>
                      <div className="text-sm font-medium">{OUTPUT_MODE_LABELS[mode]}</div>
                      <div className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                        {OUTPUT_MODE_DESCRIPTIONS[mode]}
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}

          {currentStep === 'pipeline' && <StarterPipelineStep choice={starter} onChange={setStarter} />}
        </div>

        {/* Footer — the experience step has its own Skip control in the body
            above, so only a Cancel escape hatch is shown here for it. */}
        <div
          className="flex items-center justify-between px-6 py-4 border-t"
          style={{ borderColor: 'var(--color-border)' }}
        >
          <Button variant="ghost" size="sm" onClick={isFirstStep ? onCancel : handleBack}>
            {isFirstStep ? 'Cancel' : 'Back'}
          </Button>
          {currentStep !== 'experience' && (
            <Button variant="default" size="sm" onClick={handleNext} disabled={!canAdvance}>
              {isLastStep ? 'Create project' : 'Next'}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
