import * as React from 'react'
import type { SecretInfo, VaultState } from '@shared/vault'
import { errorReason } from './error-reason'

export interface VaultNow {
  /** Null until it is known. */
  state: VaultState | null
  /** Empty while the vault is locked. */
  secrets: SecretInfo[]
  error: string | null
}

/** The vault as it is now, also after it locked by itself or was changed on another page. */
export function useVault(): VaultNow {
  const [now, setNow] = React.useState<VaultNow>({ state: null, secrets: [], error: null })
  React.useEffect(() => {
    const { vault } = window.shopfloor
    let latest = 0
    const refresh = async (): Promise<void> => {
      const turn = ++latest
      let next: VaultNow
      try {
        const state = await vault.state()
        // It can lock right after it said that it is open
        next = { state, secrets: state.unlocked ? await vault.list() : [], error: null }
      } catch (err) {
        next = { state: null, secrets: [], error: errorReason(err, 'The vault could not be read.') }
      }
      if (turn === latest) setNow(next)
    }
    const stop = vault.onChange(() => void refresh())
    void refresh()
    return () => {
      latest = -1
      stop()
    }
  }, [])
  return now
}
