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

export function saveCredential(key: string, value: string): void {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('OS encryption not available — cannot store credential securely')
  }
  const hex = safeStorage.encryptString(value).toString('hex')
  const creds = readAll()
  creds[key] = hex
  writeAll(creds)
}

export function loadCredential(key: string): string | null {
  if (!safeStorage.isEncryptionAvailable()) return null
  const creds = readAll()
  const hex = creds[key]
  if (hex == null) return null
  try {
    return safeStorage.decryptString(Buffer.from(hex, 'hex'))
  } catch {
    return null
  }
}

export function clearCredential(key: string): void {
  const creds = readAll()
  delete creds[key]
  writeAll(creds)
}
