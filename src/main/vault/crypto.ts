import type sodium from 'libsodium-wrappers-sumo'

// ---------------------------------------------------------------------------
// The only place that encrypts for the vault. libsodium does the work:
// XChaCha20-Poly1305 for what is kept, and Argon2id to turn a password into a key.
// ---------------------------------------------------------------------------

type Sodium = typeof sodium
let loaded: Promise<Sodium> | undefined

async function library(): Promise<Sodium> {
  loaded ??= import('libsodium-wrappers-sumo').then(async ({ default: found }) => {
    await found.ready
    return found
  })
  return loaded
}

export interface Sealed {
  nonce: string
  box: string
}

/** What made a key from a password. Kept beside it, so that later versions can ask for more work. */
export interface PasswordWork {
  algorithm: 'argon2id13'
  passes: number
  memoryBytes: number
  salt: string
}

const encode = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64')
const decode = (text: string): Uint8Array => new Uint8Array(Buffer.from(text, 'base64'))

export async function newKey(): Promise<Uint8Array> {
  return (await library()).crypto_aead_xchacha20poly1305_ietf_keygen()
}

/** `purpose` is checked when it is opened, so that one sealed text can't stand in for another. */
export async function seal(plain: Uint8Array | string, key: Uint8Array, purpose: string): Promise<Sealed> {
  const lib = await library()
  const nonce = lib.randombytes_buf(lib.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES)
  return { nonce: encode(nonce), box: encode(lib.crypto_aead_xchacha20poly1305_ietf_encrypt(plain, purpose, null, nonce, key)) }
}

/** Null when the key is another one, or anything was changed. */
export async function open({ nonce, box }: Sealed, key: Uint8Array, purpose: string): Promise<Uint8Array | null> {
  const lib = await library()
  try {
    return lib.crypto_aead_xchacha20poly1305_ietf_decrypt(null, decode(box), purpose, decode(nonce), key)
  } catch {
    return null
  }
}

/** Takes about half a second, which hardly matters once but makes guessing slow. */
export async function newPasswordWork(): Promise<PasswordWork> {
  const lib = await library()
  return { algorithm: 'argon2id13', passes: 3, memoryBytes: 128 * 1024 * 1024, salt: encode(lib.randombytes_buf(lib.crypto_pwhash_SALTBYTES)) }
}

export async function keyFromPassword(password: string, { passes, memoryBytes, salt }: PasswordWork): Promise<Uint8Array> {
  const lib = await library()
  // The same letter can be typed as one character or as two
  return lib.crypto_pwhash(lib.crypto_aead_xchacha20poly1305_ietf_KEYBYTES, password.normalize('NFKC'), decode(salt), passes, memoryBytes, lib.crypto_pwhash_ALG_ARGON2ID13)
}

/** Overwrites a key that is no longer needed. */
export function forget(key: Uint8Array | null): void {
  key?.fill(0)
}
