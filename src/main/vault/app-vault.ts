import { systemKeeper } from './system-keeper'
import { Vault } from './vault'

let vault: Vault | undefined

/** The vault of this person. Only the app has it open: commands and agents get what it hands them. */
export const appVault = (): Vault => (vault ??= new Vault(systemKeeper))
