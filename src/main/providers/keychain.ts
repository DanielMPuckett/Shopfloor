import { safeStorage } from 'electron'
import { readFileSync, writeFileSync, mkdirSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'

function credentialsPath(): string {
  const dir = join(homedir(), '.shopfloor')
  mkdirSync(dir, { recursive: true })
  return join(dir, 'credentials.json')
}

type CredentialsMap = Record<string, string>

function readAll(): CredentialsMap {
  try {
    return JSON.parse(readFileSync(credentialsPath(), 'utf8')) as CredentialsMap
  } catch {
    return {}
  }
}

function writeAll(creds: CredentialsMap): void {
  writeFileSync(credentialsPath(), JSON.stringify(creds, null, 2), 'utf8')
}

/** Without a keyring on Linux, Electron would "encrypt" with a password that everybody knows. */
export async function isProtected(): Promise<boolean> {
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') return false
  return safeStorage.isAsyncEncryptionAvailable()
}

async function store(key: string, value: string): Promise<void> {
  const hex = (await safeStorage.encryptStringAsync(value)).toString('hex')
  // Read only now, so that nothing saved in the meantime is lost.
  writeAll({ ...readAll(), [key]: hex })
}

export async function saveCredential(key: string, value: string): Promise<void> {
  if (!(await isProtected())) {
    throw new Error('OS encryption not available — cannot store credential securely')
  }
  await store(key, value)
}

/** Also reads what earlier versions saved with Electron's older, synchronous functions. */
export async function loadCredential(key: string): Promise<string | null> {
  const hex = readAll()[key]
  if (hex == null) return null
  try {
    if (!(await isProtected())) return null
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(Buffer.from(hex, 'hex'))
    // The system has a newer key. Unless the credential was changed or removed just now.
    if (shouldReEncrypt && readAll()[key] === hex) await store(key, result).catch(() => undefined)
    return result
  } catch {
    return null
  }
}

export function clearCredential(key: string): void {
  const creds = readAll()
  delete creds[key]
  writeAll(creds)
}
