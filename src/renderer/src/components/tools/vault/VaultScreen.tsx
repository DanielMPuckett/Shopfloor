import * as React from 'react'
import { Lock, Plus, Search } from 'lucide-react'
import { SendItem } from '@components/tools/SendItem'
import { ResultBar } from '@components/tools/ResultBar'
import { ToolFrame } from '@components/tools/ToolFrame'
import type { ToolScreenProps } from '@components/tools/screens'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { useVault } from '@renderer/lib/use-vault'
import { cn } from '@renderer/lib/utils'
import { isUsedBy, type SecretInfo, type SecretUser } from '@shared/vault'
import { KIND_ICONS, KIND_LABELS } from './kinds'
import { OpenVault } from './OpenVault'
import { SecretForm } from './SecretForm'
import { SecretView } from './SecretView'
import { VaultSettings } from './VaultSettings'

const TOOL_ID = 'password-and-secrets-vault'
type Showing = { what: 'secret'; id: string } | { what: 'edit'; id: string } | { what: 'new'; given?: string } | null

const has = (secret: SecretInfo, text: string): boolean => [secret.name, KIND_LABELS[secret.kind], ...Object.values(secret.shown)].some((part) => part.toLowerCase().includes(text.toLowerCase()))

/** The secrets of this person, for all their projects. */
export function VaultScreen({ project, opened }: ToolScreenProps): React.JSX.Element {
  const { state, secrets, error } = useVault()
  const [users, setUsers] = React.useState<SecretUser[]>([])
  const [search, setSearch] = React.useState('')
  const [showing, setShowing] = React.useState<Showing>(() => (opened?.item.type === 'text' ? { what: 'new', given: String(opened.item.value) } : null))
  const unlocked = state?.unlocked === true && state.damage == null

  React.useEffect(() => {
    let left = false
    window.shopfloor.vault.users().then(
      (found) => {
        if (!left) setUsers(found)
      },
      () => undefined
    )
    return () => {
      left = true
    }
  }, [secrets])

  // A name that was sent here opens that secret
  const asked = opened?.item.type === 'secret-ref' ? (opened.item.value as { name: string }).name : null
  const askedFor = asked != null ? secrets.find((secret) => isUsedBy(secret, { ref: asked })) : undefined
  const now = showing ?? (askedFor != null ? { what: 'secret' as const, id: askedFor.id } : null)
  const chosen = now != null && now.what !== 'new' ? secrets.find(({ id }) => id === now.id) : undefined

  async function lock(): Promise<void> {
    try {
      await window.shopfloor.vault.lock()
    } catch (err) {
      toast.error('The vault could not be locked', { description: errorReason(err, 'Please try again.') })
    }
  }

  const matching = secrets.filter((secret) => has(secret, search.trim()))
  const missing = unlocked ? [...new Set(users.filter((user) => !secrets.some((secret) => isUsedBy(secret, user))).map(({ ref }) => ref.split('/')[0]))] : []
  return (
    <ToolFrame
      name="Password and secrets vault"
      workingOn={opened != null ? { id: opened.name, type: opened.item.type, name: opened.name } : undefined}
      sideLabel="Secrets"
      detailsLabel="Vault"
      actions={
        unlocked && (
          <>
            <Button size="sm" variant="ghost" leftIcon={<Lock size={14} aria-hidden="true" />} onClick={() => void lock()}>Lock</Button>
            <Button size="sm" leftIcon={<Plus size={14} aria-hidden="true" />} onClick={() => setShowing({ what: 'new' })}>New secret</Button>
          </>
        )
      }
      result={
        error != null ? (
          <ResultBar state="failed" reason={error} />
        ) : asked != null && unlocked && askedFor == null ? (
          <ResultBar state="needs-you" reason={`The vault has no secret "${asked}".`} />
        ) : missing.length > 0 ? (
          <ResultBar state="needs-you" reason={`Pipelines ask for secrets that aren’t here: ${missing.join(', ')}`} />
        ) : undefined
      }
      side={
        unlocked && (
          <>
            <div className="p-3">
              <Input type="search" aria-label="Find a secret" placeholder="Find" leftIcon={<Search size={14} aria-hidden="true" />} className="pl-9" value={search} onClear={() => setSearch('')} onChange={(event) => setSearch(event.target.value)} />
            </div>
            {matching.length === 0 && <p className="px-5 pb-4 text-sm text-text-muted">{secrets.length === 0 ? 'None yet' : 'None found'}</p>}
            <ul aria-label="Secrets" className="divide-y divide-border">
              {matching.map((secret) => {
                const Icon = KIND_ICONS[secret.kind]
                return (
                  <li key={secret.id}>
                    <button
                      type="button"
                      aria-current={secret.id === chosen?.id ? 'true' : undefined}
                      className={cn('flex w-full items-center gap-3 px-5 py-2.5 text-left -outline-offset-2 hover:bg-accent-subtle', secret.id === chosen?.id && 'bg-accent-subtle')}
                      onClick={() => setShowing({ what: 'secret', id: secret.id })}
                    >
                      <Icon size={16} className="shrink-0 text-text-muted" aria-label={KIND_LABELS[secret.kind]} />
                      <span className="min-w-0">
                        <span className="block truncate font-mono text-xs" title={secret.name}>{secret.name}</span>
                        {secret.shown['username'] != null && <span className="block truncate text-xs text-text-muted">{secret.shown['username']}</span>}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </>
        )
      }
      details={unlocked && <VaultSettings state={state} />}
    >
      {state == null ? null : !unlocked ? (
        <div className="p-6"><OpenVault state={state} /></div>
      ) : now?.what === 'new' || (now?.what === 'edit' && chosen != null) ? (
        <SecretForm
          key={now.what === 'edit' ? now.id : 'new'}
          secret={now.what === 'edit' ? chosen : undefined}
          given={now.what === 'new' ? now.given : undefined}
          onSaved={({ id }) => setShowing({ what: 'secret', id })}
          onCancel={() => setShowing(now.what === 'edit' ? { what: 'secret', id: now.id } : null)}
        />
      ) : chosen != null ? (
        <>
          <SecretView secret={chosen} users={users.filter((user) => isUsedBy(chosen, user))} onEdit={() => setShowing({ what: 'edit', id: chosen.id })} />
          <p className="flex items-center gap-1 px-5 pb-5 text-sm text-text-muted">
            Send its name, never its value
            <SendItem
              projectId={project.id}
              currentToolId={TOOL_ID}
              source={{ name: chosen.name, type: 'secret-ref', item: { type: 'secret-ref', value: { name: chosen.name } }, from: { tool: 'Password and secrets vault', madeBy: 'you', at: new Date(chosen.changedAt).toISOString() } }}
            />
          </p>
        </>
      ) : (
        <p className="p-6 text-sm text-text-muted">{secrets.length === 0 ? 'Add your first secret with New secret' : 'Choose a secret'}</p>
      )}
    </ToolFrame>
  )
}
