import * as React from 'react'
import type { GithubProjectSetup } from '@shared/ipc-types'
import { GithubSignIn } from '@components/GithubSignIn'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { StateLabel } from '@components/ui/StateLabel'
import { errorMessage } from '@renderer/lib/utils'

export interface GithubProjectSetupPanelProps {
  projectPath: string
  setup: GithubProjectSetup
  /** Reads the setup again, after a change or on request. */
  onChanged: () => Promise<void>
  /** The project has a repository to review. */
  onDone: () => void
  /** Leaves without a change. Only given when there is something to go back to. */
  onCancel?: () => void
}

/** Connects a project to GitHub from its Review page: the account, then the repository. */
export function GithubProjectSetupPanel({
  projectPath,
  setup,
  onChanged,
  onDone,
  onCancel
}: GithubProjectSetupPanelProps): React.JSX.Element {
  const [switching, setSwitching] = React.useState(false)
  // Kept here, because the form starts again after a failed try.
  const [error, setError] = React.useState<string | null>(null)
  const signedIn = setup.connected && !switching

  return (
    <div className="h-full overflow-y-auto p-5 text-text">
      <div className="max-w-md">
        <h1 className="text-lg font-semibold">Set up GitHub</h1>

        <section aria-label="Account" className="border-b border-border py-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold">Account</h2>
            {signedIn ? (
              <span className="flex items-center gap-3 text-xs">
                <StateLabel state="done">
                  {setup.login == null ? 'Connected' : `Connected as ${setup.login}`}
                </StateLabel>
                <Button variant="link" size="sm" className="px-0" onClick={() => setSwitching(true)}>
                  Change
                </Button>
              </span>
            ) : (
              <span className="text-xs">
                <StateLabel state="waiting">Not connected</StateLabel>
              </span>
            )}
          </div>
          {!signedIn && (
            <div className="pt-4">
              <GithubSignIn
                browserSignIn={setup.browserSignIn}
                onConnected={() => {
                  setSwitching(false)
                  void onChanged()
                }}
              />
            </div>
          )}
        </section>

        <RepositorySection
          // Starts again from what the project has now, such as a repository just created.
          key={`${setup.originUrl} ${setup.repo}`}
          projectPath={projectPath}
          setup={setup}
          disabled={!signedIn}
          error={error}
          onError={setError}
          onChanged={onChanged}
          onDone={onDone}
        />

        {onCancel != null && (
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Back to pull requests
          </Button>
        )}
      </div>
    </div>
  )
}

function RepositorySection({
  projectPath,
  setup,
  disabled,
  error,
  onError,
  onChanged,
  onDone
}: {
  projectPath: string
  setup: GithubProjectSetup
  disabled: boolean
  error: string | null
  onError: (error: string | null) => void
  onChanged: () => Promise<void>
  onDone: () => void
}): React.JSX.Element {
  const canCreate = setup.originUrl == null
  const pushesElsewhere = setup.originUrl != null && setup.originRepo == null
  const [create, setCreate] = React.useState(canCreate && setup.repo == null)
  const [repo, setRepo] = React.useState(setup.repo ?? setup.originRepo ?? '')
  const [name, setName] = React.useState(setup.suggestedName)
  const [isPrivate, setIsPrivate] = React.useState(true)
  const [openPullRequests, setOpenPullRequests] = React.useState(!pushesElsewhere)
  const [busy, setBusy] = React.useState(false)

  async function save(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    setBusy(true)
    onError(null)
    // A project that opens them already keeps doing so, and isn't asked.
    const pullRequests = openPullRequests && !setup.opensPullRequests
    try {
      if (create) await window.shopfloor.github.createRepo(projectPath, name.trim(), isPrivate, pullRequests)
      else await window.shopfloor.github.connectRepo(projectPath, repo.trim(), pullRequests)
      onDone()
    } catch (err) {
      onError(errorMessage(err))
      // A failed first push still leaves a new repository to connect to.
      await onChanged()
    } finally {
      setBusy(false)
    }
  }

  if (!setup.hasCommits) {
    return (
      <section aria-label="Repository" className="flex flex-col items-start gap-3 py-5">
        <h2 className="text-sm font-semibold">Repository</h2>
        <p className="text-sm">This project has no Git commits yet, so there is nothing to send to GitHub.</p>
        <Button variant="secondary" size="sm" onClick={() => void onChanged()}>
          Check again
        </Button>
      </section>
    )
  }

  return (
    <section aria-label="Repository" className="py-5">
      <form onSubmit={(event) => void save(event)}>
        <fieldset disabled={disabled || busy} className="flex flex-col gap-4 disabled:opacity-60">
          <h2 className="text-sm font-semibold">Repository</h2>

          {canCreate && (
            <div role="radiogroup" aria-label="Repository to use" className="flex gap-5 text-sm">
              <Choice name="github-repo-source" checked={create} onSelect={() => setCreate(true)}>
                Create a new one
              </Choice>
              <Choice name="github-repo-source" checked={!create} onSelect={() => setCreate(false)}>
                Use one on GitHub
              </Choice>
            </div>
          )}

          {create ? (
            <>
              <Input id="github-repo-name" label="Name" value={name} onChange={(event) => setName(event.target.value)} />
              <div role="radiogroup" aria-label="Who can see it" className="flex gap-5 text-sm">
                <Choice name="github-repo-visibility" checked={isPrivate} onSelect={() => setIsPrivate(true)}>
                  Private
                </Choice>
                <Choice name="github-repo-visibility" checked={!isPrivate} onSelect={() => setIsPrivate(false)}>
                  Public
                </Choice>
              </div>
            </>
          ) : (
            <Input
              id="github-repo"
              label="Name on GitHub"
              placeholder="owner/name"
              value={repo}
              onChange={(event) => setRepo(event.target.value)}
            />
          )}

          {pushesElsewhere ? (
            <p className="text-sm text-text-muted">
              Finished work goes to {setup.originUrl}, so Shopfloor can&apos;t open pull requests for it on GitHub.
            </p>
          ) : (
            !setup.opensPullRequests && (
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="accent-accent"
                  checked={openPullRequests}
                  onChange={(event) => setOpenPullRequests(event.target.checked)}
                />
                Open a pull request when a task finishes
              </label>
            )
          )}

          {error != null && (
            <p role="alert" className="whitespace-pre-wrap break-words text-xs text-error">
              {error}
            </p>
          )}

          <div>
            <Button type="submit" loading={busy} disabled={disabled || busy || (create ? name : repo).trim() === ''}>
              {create ? 'Create and push' : 'Connect repository'}
            </Button>
          </div>
        </fieldset>
      </form>
    </section>
  )
}

function Choice({
  name,
  checked,
  onSelect,
  children
}: {
  name: string
  checked: boolean
  onSelect: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <label className="flex cursor-pointer items-center gap-2">
      <input type="radio" name={name} className="accent-accent" checked={checked} onChange={onSelect} />
      {children}
    </label>
  )
}
