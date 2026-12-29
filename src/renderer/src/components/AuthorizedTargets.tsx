import * as React from 'react'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { Textarea } from '@components/ui/Textarea'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import type { AuthorizedTarget, AuthorizedTargets, AuthorizedTargetsInput, RefusedAttempt } from '@shared/authorized-targets'

type Form = Omit<AuthorizedTargetsInput, 'targets' | 'except'> & { targets: string; except: string }

const lines = (entries: AuthorizedTarget[] = []): string => entries.map((e) => e.target).join('\n')

function formOf(list: AuthorizedTargets | null): Form {
  return {
    permission: list?.permission ?? '',
    from: list?.from ?? '',
    to: list?.to ?? '',
    targets: lines(list?.targets),
    except: lines(list?.except),
    rules: list?.rules ?? ''
  }
}

/** What the project's security tools may work on. Only here, by a person, can it be changed. */
export function AuthorizedTargetsSection({ projectId }: { projectId: string }): React.JSX.Element {
  const [saved, setSaved] = React.useState<AuthorizedTargets | null>(null)
  const [refused, setRefused] = React.useState<RefusedAttempt[]>([])
  const [form, setForm] = React.useState<Form>(formOf(null))
  const [error, setError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    window.shopfloor.authorizedTargets.get(projectId).then(
      ({ list, refused: attempts }) => {
        setSaved(list)
        setForm(formOf(list))
        setRefused(attempts)
      },
      (err: unknown) => setError(errorReason(err, 'The authorized targets could not be read'))
    )
  }, [projectId])

  const field = (name: keyof Form): { value: string; onChange: (event: { target: { value: string } }) => void } => ({
    value: form[name],
    onChange: ({ target }) => setForm((prev) => ({ ...prev, [name]: target.value }))
  })

  async function save(): Promise<void> {
    setSaving(true)
    setError(null)
    try {
      const list = await window.shopfloor.authorizedTargets.save(projectId, { ...form, targets: form.targets.split('\n'), except: form.except.split('\n') })
      setSaved(list)
      setForm(formOf(list))
      toast.success('Saved')
    } catch (err) {
      setError(errorReason(err, 'The authorized targets could not be saved'))
    } finally {
      setSaving(false)
    }
  }

  const names = [...(saved?.targets ?? []), ...(saved?.except ?? [])].filter((t) => t.addresses != null)
  const incomplete = [form.permission, form.from, form.to, form.targets].some((text) => text.trim() === '')

  return (
    <section aria-label="Authorized targets" className="mt-8 max-w-lg">
      <h2 className="mb-1 text-sm font-semibold text-text">Authorized targets</h2>
      <p className="mb-4 text-xs text-text-muted">
        Security tools only work on what is listed here, between these dates. Agents can read this list and never change it.
      </p>
      <div className="flex flex-col gap-4">
        <Input label="Permission from" hint="Who gave it, and where it is written down" {...field('permission')} />
        <div className="grid grid-cols-2 gap-4">
          <Input label="First day" type="date" {...field('from')} />
          <Input label="Last day" type="date" {...field('to')} />
        </div>
        <Textarea label="Targets" className="font-mono" placeholder={'shop.example.com\n192.0.2.0/24'} hint="One name, address or range on each line" {...field('targets')} />
        <Textarea label="Leave alone" className="font-mono" hint="Never touched, even inside a range above. A name covers all names under it." {...field('except')} />
        <Textarea label="Other rules" hint="For the people and agents who do the work, such as hours or forbidden methods" {...field('rules')} />
        {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
        <div>
          <Button size="sm" loading={saving} disabled={incomplete || saving} onClick={() => void save()}>Save targets</Button>
        </div>
      </div>

      {names.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-1 text-sm font-medium text-text">Where the names lead</h3>
          <p className="mb-2 text-xs text-text-muted">Looked up when you saved. If a name moves to another address, tools stop until you save again.</p>
          <ul aria-label="Where the names lead" className="divide-y divide-border border-y border-border">
            {names.map(({ target, addresses = [] }) => (
              <li key={target} className="py-2">
                <p className="break-all font-mono text-xs text-text">{target}</p>
                <p className="break-all font-mono text-xs text-text-muted">{addresses.length > 0 ? addresses.join(', ') : 'Not found'}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {refused.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-2 text-sm font-medium text-text">Refused attempts</h3>
          <ul aria-label="Refused attempts" className="max-h-80 divide-y divide-border overflow-y-auto border-y border-border">
            {refused.map((attempt, i) => (
              <li key={`${attempt.at} ${i}`} className="py-2">
                <p className="break-all text-sm text-text">{attempt.target}</p>
                <p className="text-xs text-text-muted">{attempt.reason}</p>
                <p className="text-xs text-text-muted">
                  {[`${attempt.tool}, ${attempt.action}`, attempt.pipeline != null ? `${attempt.pipeline} pipeline` : null, attempt.step, new Date(attempt.at).toLocaleString()].filter((part) => part != null).join(' · ')}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
