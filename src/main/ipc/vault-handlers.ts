import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import type { VaultApi } from '../../shared/vault'
import { appVault, copyForAWhile, vaultChanged } from '../vault/app-vault'
import { addImported, deleteImported, exportTo, forgetImport, openImport, readImport } from '../vault/transfer'
import { usersOfSecrets } from '../vault/users'

export function registerVaultHandlers(projects: () => Array<{ id: string; name: string; path: string }>): void {
  const vault = appVault()
  const changing = async <T>(work: Promise<T>): Promise<T> => {
    const result = await work
    vaultChanged()
    return result
  }
  const api: VaultApi = {
    state: () => vault.state(),
    create: async (password, systemUnlock) => {
      await vault.create(password)
      if (systemUnlock) await changing(vault.setSystemUnlock(true))
    },
    unlock: (password) => vault.unlock(password),
    unlockWithSystem: () => vault.unlockWithSystem(),
    lock: async () => vault.lock(),
    list: () => vault.list(),
    users: () => usersOfSecrets(projects()),
    warnings: () => vault.warnings(),
    dismissWarning: (id, kind, dismissed) => changing(vault.dismissWarning(id, kind, dismissed)),
    value: (id, field) => vault.value(id, field),
    copy: async (id, field) => copyForAWhile(await vault.value(id, field)),
    add: (secret) => changing(vault.add(secret)),
    edit: (id, change) => changing(vault.edit(id, change)),
    remove: (id) => changing(vault.remove(id)),
    readImport: () => readImport(vault),
    openImport: (password) => openImport(vault, password),
    addImported: (places) => changing(addImported(vault, places)),
    deleteImported,
    forgetImport: async () => forgetImport(),
    exportTo: (format, password, newPassword) => exportTo(vault, format, password, newPassword),
    setLockAfter: (minutes) => changing(vault.setLockAfter(minutes)),
    changePassword: (old, password) => vault.changePassword(old, password),
    setSystemUnlock: (on) => changing(vault.setSystemUnlock(on)),
    useSecondCopy: () => changing(vault.useSecondCopy())
  }
  ipcMain.handle(IPC_CHANNELS.VAULT_CALL, (_event, method: keyof VaultApi, ...args: unknown[]) => {
    if (!Object.hasOwn(api, method)) throw new Error('The vault can’t do this.')
    return (api[method] as (...given: unknown[]) => Promise<unknown>)(...args)
  })
}
