import * as React from 'react'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { errorMessage } from '@renderer/lib/utils'

/** Opens GitHub's form with the name and the permissions filled in. */
const NEW_TOKEN_URL = 'https://github.com/settings/tokens/new?description=Shopfloor&scopes=repo,workflow'

export interface GithubSignInProps {
  /** Whether this build can sign in through the browser. */
  browserSignIn: boolean
  onConnected: () => void
}

/** Connects a GitHub account, from Settings or from a project's Review page. */
export function GithubSignIn({ browserSignIn, onConnected }: GithubSignInProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-5">
      {browserSignIn && <BrowserSignIn onConnected={onConnected} />}
      <TokenSignIn onConnected={onConnected} />
    </div>
  )
}

function TokenSignIn({ onConnected }: { onConnected: () => void }): React.JSX.Element {
  const [token, setToken] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  async function connect(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await window.shopfloor.github.connectToken(token)
      setToken('')
      onConnected()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => void connect(event)}>
      <Input
        id="github-token"
        label="GitHub token"
        type="password"
        autoComplete="off"
        className="font-mono"
        value={token}
        onChange={(event) => setToken(event.target.value)}
      />
      {error != null && (
        <p role="alert" className="text-xs text-error">
          {error}
        </p>
      )}
      <div className="flex items-center gap-4">
        <Button type="submit" size="sm" loading={busy} disabled={busy || token.trim() === ''}>
          Connect account
        </Button>
        <a
          href={NEW_TOKEN_URL}
          target="_blank"
          rel="noreferrer"
          className="text-xs text-text underline decoration-2 underline-offset-4 hover:decoration-running"
        >
          Create a token on GitHub
        </a>
      </div>
    </form>
  )
}

function BrowserSignIn({ onConnected }: { onConnected: () => void }): React.JSX.Element {
  const [code, setCode] = React.useState<{ userCode: string; verificationUri: string } | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const pollTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)

  React.useEffect(() => {
    return () => {
      if (pollTimer.current != null) clearTimeout(pollTimer.current)
    }
  }, [])

  function fail(message: string): void {
    setCode(null)
    setError(message)
  }

  async function start(): Promise<void> {
    setError(null)
    try {
      const flow = await window.shopfloor.github.startDeviceFlow()
      setCode(flow)
      schedulePoll(flow.deviceCode, flow.interval)
    } catch (err) {
      fail(errorMessage(err))
    }
  }

  function schedulePoll(deviceCode: string, intervalSeconds: number): void {
    pollTimer.current = setTimeout(() => {
      window.shopfloor.github
        .pollDeviceFlow(deviceCode)
        .then((result) => {
          switch (result.status) {
            case 'pending':
              return schedulePoll(deviceCode, intervalSeconds)
            case 'slow_down':
              return schedulePoll(deviceCode, result.interval)
            case 'success':
              return onConnected()
            case 'expired':
              return fail('The code expired before you entered it.')
            case 'error':
              return fail(result.message)
          }
        })
        .catch((err: unknown) => fail(errorMessage(err)))
    }, intervalSeconds * 1000)
  }

  if (code != null) {
    return (
      <div className="flex flex-col gap-2 text-sm">
        <p>
          Enter this code at{' '}
          <a
            href={code.verificationUri}
            target="_blank"
            rel="noreferrer"
            className="underline decoration-2 underline-offset-4 hover:decoration-running"
          >
            {code.verificationUri}
          </a>
        </p>
        <p className="font-mono text-lg font-semibold">{code.userCode}</p>
        <p className="text-xs text-text-muted">Waiting for GitHub…</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col items-start gap-3">
      {error != null && (
        <p role="alert" className="text-xs text-error">
          {error}
        </p>
      )}
      <Button size="sm" onClick={() => void start()}>
        {error == null ? 'Sign in with your browser' : 'Try again'}
      </Button>
    </div>
  )
}
