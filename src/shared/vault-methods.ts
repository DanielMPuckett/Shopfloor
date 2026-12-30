import type { VaultApi } from './vault'

/** Apart from the rest, which would load more into every page. */
export const VAULT_METHODS = [
  'state', 'create', 'unlock', 'unlockWithSystem', 'lock', 'list', 'users', 'warnings', 'dismissWarning', 'value', 'copy', 'add', 'edit', 'remove', 'readImport', 'openImport', 'addImported', 'deleteImported', 'forgetImport', 'exportTo', 'setLockAfter', 'changePassword', 'setSystemUnlock', 'useSecondCopy'
] as const satisfies ReadonlyArray<keyof VaultApi>
