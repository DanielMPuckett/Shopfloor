import * as React from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { Button } from '@components/ui/Button'

export interface WizardConfig {
  name: string
  maxWorktrees: number
  outputMode: 'pr' | 'branch' | 'local'
}

export interface ProjectSetupWizardProps {
  open: boolean
  projectPath: string
  onComplete: (config: WizardConfig) => void
  onCancel: () => void
}

type Step = 1 | 2 | 3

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

export function ProjectSetupWizard({
  open,
  projectPath,
  onComplete,
  onCancel
}: ProjectSetupWizardProps): React.JSX.Element {
  const dirName = projectPath.split(/[\\/]/).filter(Boolean).pop() ?? 'my-project'

  const [step, setStep] = React.useState<Step>(1)
  const [name, setName] = React.useState(dirName)
  const [maxWorktrees, setMaxWorktrees] = React.useState(3)
  const [outputMode, setOutputMode] = React.useState<WizardConfig['outputMode']>('branch')

  // Reset when opened
  React.useEffect(() => {
    if (open) {
      setStep(1)
      setName(dirName)
      setMaxWorktrees(3)
      setOutputMode('branch')
    }
  }, [open, dirName])

  function handleNext(): void {
    if (step < 3) setStep((s) => (s + 1) as Step)
    else handleFinish()
  }

  function handleBack(): void {
    if (step > 1) setStep((s) => (s - 1) as Step)
  }

  function handleFinish(): void {
    onComplete({ name: name.trim() || dirName, maxWorktrees, outputMode })
  }

  const canAdvance = step === 1 ? name.trim().length > 0 : true

  return (
    <Dialog.Root open={open} onOpenChange={(v) => { if (!v) onCancel() }}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-40 bg-black/50 animate-in fade-in-0"
        />
        <Dialog.Content
          className={cn(
            'fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2',
            'w-full max-w-md rounded-lg shadow-xl',
            'animate-in fade-in-0 zoom-in-95'
          )}
          style={{
            backgroundColor: 'var(--color-bg)',
            border: '1px solid var(--color-border)',
            color: 'var(--color-text)'
          }}
          aria-describedby="wizard-description"
        >
          {/* Header */}
          <div
            className="flex items-center justify-between px-6 py-4 border-b"
            style={{ borderColor: 'var(--color-border)' }}
          >
            <div>
              <Dialog.Title className="text-base font-semibold">
                Set up project
              </Dialog.Title>
              <p
                id="wizard-description"
                className="text-xs mt-0.5"
                style={{ color: 'var(--color-text-muted)' }}
              >
                Step {step} of 3
              </p>
            </div>
            <Dialog.Close asChild>
              <button
                className={cn(
                  'rounded-md p-1 transition-colors',
                  'hover:bg-bg-subtle',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
                )}
                aria-label="Cancel setup"
              >
                <X size={16} />
              </button>
            </Dialog.Close>
          </div>

          {/* Step progress */}
          <div className="flex gap-1.5 px-6 pt-4">
            {([1, 2, 3] as Step[]).map((s) => (
              <div
                key={s}
                className="h-1 flex-1 rounded-full transition-colors"
                style={{
                  backgroundColor:
                    s <= step ? 'var(--color-accent)' : 'var(--color-border)'
                }}
              />
            ))}
          </div>

          {/* Body */}
          <div className="px-6 py-5 min-h-[160px]">
            {step === 1 && (
              <div className="space-y-3">
                <label
                  htmlFor="wizard-name"
                  className="block text-sm font-medium"
                >
                  Project name
                </label>
                <input
                  id="wizard-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={cn(
                    'w-full rounded-md px-3 py-2 text-sm',
                    'border focus:outline-none focus:ring-2 focus:ring-accent'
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

            {step === 2 && (
              <div className="space-y-3">
                <label
                  htmlFor="wizard-worktrees"
                  className="block text-sm font-medium"
                >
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
                    'border focus:outline-none focus:ring-2 focus:ring-accent'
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

            {step === 3 && (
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
                        <div
                          className="text-xs"
                          style={{ color: 'var(--color-text-muted)' }}
                        >
                          {OUTPUT_MODE_DESCRIPTIONS[mode]}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div
            className="flex items-center justify-between px-6 py-4 border-t"
            style={{ borderColor: 'var(--color-border)' }}
          >
            <Button
              variant="ghost"
              size="sm"
              onClick={step === 1 ? onCancel : handleBack}
            >
              {step === 1 ? 'Cancel' : 'Back'}
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={handleNext}
              disabled={!canAdvance}
            >
              {step === 3 ? 'Create project' : 'Next'}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
