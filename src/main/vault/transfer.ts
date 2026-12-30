import { readFile, rm, stat } from 'fs/promises'
import { basename } from 'path'
import type { ExportFormat, ImportPreview } from '../../shared/vault'
import { pickPath, pickSavePath } from '../open-dialog'
import { readExport, type FoundSecret, type ReadExport } from './read-export'
import { openCopy, sealCopy, type Vault } from './vault'
import { VaultError, write } from './vault-file'
import { toBitwarden, toCsv } from './write-export'

// Import and export. The pages only get what the preview shows: the values stay
// here until the person says which ones to add, or the vault locks.

let waiting: { path: string; encrypted?: string; read?: ReadExport; added?: boolean } | null = null

export const forgetImport = (): void => void (waiting = null)

const LARGEST = 50 * 1024 * 1024

export async function readImport(vault: Vault): Promise<ImportPreview | 'password' | null> {
  forgetImport()
  const path = await pickPath({
    title: 'Import passwords',
    properties: ['openFile'],
    filters: [{ name: 'Exports of password managers', extensions: ['1pux', 'csv', 'json', 'xml', 'zip', 'shopfloor-vault'] }, { name: 'All files', extensions: ['*'] }]
  })
  if (path == null) return null
  if ((await stat(path)).size > LARGEST) throw new VaultError('refused', 'This file is too large to be an export of passwords.')
  const bytes = await readFile(path)
  if (/^\s*\{\s*"format"\s*:\s*"shopfloor-vault"/.test(bytes.subarray(0, 200).toString('utf8'))) {
    waiting = { path, encrypted: bytes.toString('utf8') }
    return 'password'
  }
  return preview(vault, path, readExport(bytes))
}

export async function openImport(vault: Vault, password: string): Promise<ImportPreview> {
  if (waiting?.encrypted == null) throw gone()
  const { path, encrypted } = waiting
  return preview(vault, path, { from: 'Shopfloor', secrets: await openCopy(encrypted, password), empty: 0 })
}

async function preview(vault: Vault, path: string, read: ReadExport): Promise<ImportPreview> {
  const items = await vault.compare(read.secrets)
  waiting = { path, read }
  return { file: basename(path), from: read.from, items, empty: read.empty }
}

export async function addImported(vault: Vault, places: number[]): Promise<number> {
  if (waiting?.read == null) throw gone()
  const { path, read } = waiting
  const chosen = [...new Set(places)].map((i): FoundSecret | undefined => read.secrets[i]).filter((secret) => secret != null)
  await vault.addAll(chosen)
  waiting = { path, added: true }
  return chosen.length
}

export async function deleteImported(): Promise<void> {
  if (waiting?.added !== true) throw gone()
  await rm(waiting.path)
  forgetImport()
}

const gone = (): VaultError => new VaultError('refused', 'The vault was locked in the meantime. Choose the file again.')

const FILES: Record<ExportFormat, { extension: string; name: string }> = {
  encrypted: { extension: 'shopfloor-vault', name: 'Encrypted export' },
  json: { extension: 'json', name: 'Bitwarden JSON' },
  csv: { extension: 'csv', name: 'Table' }
}

export async function exportTo(vault: Vault, format: ExportFormat, password: string, newPassword = ''): Promise<string | null> {
  const secrets = await vault.everything(password)
  const text = format === 'encrypted' ? await sealCopy(secrets, newPassword) : format === 'json' ? toBitwarden(secrets) : toCsv(secrets)
  const { extension, name } = FILES[format]
  const path = await pickSavePath(`passwords.${extension}`, { title: 'Export passwords', filters: [{ name, extensions: [extension] }] })
  if (path == null) return null
  await write(path, text)
  return path
}
