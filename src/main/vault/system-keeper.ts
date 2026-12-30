import { safeStorage, systemPreferences } from 'electron'
import { isProtected } from '../providers/keychain'
import type { SystemKeeper } from './vault'

/**
 * Keeps the key of the vault with the system: the Keychain on macOS, the data
 * protection of Windows, or the keyring on Linux. Only the person who is signed
 * in gets it back. A Mac with Touch ID asks for a fingerprint first.
 */
export const systemKeeper: SystemKeeper = {
  problem: async () => ((await isProtected()) ? null : 'This computer has no safe place for the key, such as a keyring. The vault opens with its password.'),
  keep: async (text) => (await safeStorage.encryptStringAsync(text)).toString('base64'),
  giveBack: async (kept) => {
    if (process.platform === 'darwin' && systemPreferences.canPromptTouchID()) await systemPreferences.promptTouchID('open the Password and secrets vault')
    if (!(await isProtected())) throw new Error('The system has no key to open it with.')
    return (await safeStorage.decryptStringAsync(Buffer.from(kept, 'base64'))).result
  }
}
