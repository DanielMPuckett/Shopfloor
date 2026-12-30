import * as React from 'react'
import { Button } from '@components/ui/Button'
import { Hint } from '@components/ui/Hint'
import { Input } from '@components/ui/Input'
import { Textarea } from '@components/ui/Textarea'
import { errorReason } from '@renderer/lib/error-reason'
import { runSpaceLimits, type RunSpaceLimits } from '@shared/run-space'

type Form = Record<keyof RunSpaceLimits, string>

const LABELS: Record<keyof RunSpaceLimits, string> = {
  read: 'Can read',
  write: 'Can read and change',
  network: 'Can reach',
  memory_mb: 'Memory, in MB',
  minutes: 'Minutes',
  snapshots_mb: 'All snapshots, in MB'
}

const formOf = (limits: RunSpaceLimits): Form => ({
  read: limits.read.join('\n'),
  write: limits.write.join('\n'),
  network: limits.network.join('\n'),
  memory_mb: String(limits.memory_mb),
  minutes: String(limits.minutes),
  snapshots_mb: String(limits.snapshots_mb)
})

const entries = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter((line) => line !== '')
/** An empty field is not zero. */
const number = (text: string): number => (text.trim() === '' ? NaN : Number(text))

const parse = (form: Form): ReturnType<typeof runSpaceLimits.safeParse> =>
  runSpaceLimits.safeParse({ read: entries(form.read), write: entries(form.write), network: entries(form.network), memory_mb: number(form.memory_mb), minutes: number(form.minutes), snapshots_mb: number(form.snapshots_mb) })

export interface LimitsFormProps {
  limits: RunSpaceLimits
  save: (limits: RunSpaceLimits) => Promise<void>
  /** Says whether there are changes that no command follows yet. */
  onUnsaved: (unsaved: boolean) => void
}

/** What every command in the project's run space may use. Only here, by a person, can it be changed. */
export function LimitsForm({ limits, save, onUnsaved }: LimitsFormProps): React.JSX.Element {
  const [form, setForm] = React.useState(formOf(limits))
  const [error, setError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const saved = formOf(limits)
  const key = JSON.stringify(saved)
  // Also after an attempt was allowed, or the file was changed elsewhere
  React.useEffect(() => setForm(JSON.parse(key) as Form), [key])

  const unsaved = JSON.stringify(form) !== key
  React.useEffect(() => onUnsaved(unsaved), [unsaved, onUnsaved])

  const field = (name: keyof Form): { label: string; value: string; onChange: (event: { target: { value: string } }) => void } => ({
    label: LABELS[name],
    value: form[name],
    onChange: ({ target }) => setForm((prev) => ({ ...prev, [name]: target.value }))
  })

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    const parsed = parse(form)
    if (!parsed.success) {
      const [issue] = parsed.error.issues
      return setError(`${LABELS[issue.path[0] as keyof Form]}: ${issue.message}`)
    }
    setSaving(true)
    setError(null)
    try {
      await save(parsed.data)
    } catch (err) {
      setError(errorReason(err, 'The limits could not be saved.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form aria-label="Limits" className="flex flex-col gap-4 p-5" onSubmit={(event) => void submit(event)}>
      <h2 className="flex items-center gap-1 text-lg font-bold">
        Limits
        <Hint label="limits">They hold for every command in this project’s run space, also those of pipelines and agents. Everything else is blocked. Only a person can change them.</Hint>
      </h2>
      <Textarea {...field('write')} className="font-mono" hint="One folder on each line. A dot is the project." />
      <Textarea {...field('read')} className="font-mono" placeholder="~/datasets" hint="Folders or files outside the project" />
      <Textarea {...field('network')} className="font-mono" placeholder="registry.npmjs.org" hint="One address on each line. *.example.com covers all names under it." />
      <div className="grid grid-cols-2 gap-4">
        <Input {...field('memory_mb')} inputMode="numeric" />
        <Input {...field('minutes')} inputMode="decimal" />
      </div>
      <Input {...field('snapshots_mb')} inputMode="numeric" hint="The oldest are deleted first" />
      {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={saving} disabled={!unsaved || saving}>Save limits</Button>
        {unsaved && <Button type="button" size="sm" variant="ghost" onClick={() => setForm(saved)}>Undo changes</Button>}
      </div>
    </form>
  )
}
