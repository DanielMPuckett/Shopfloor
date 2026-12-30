import { createHash, randomBytes } from 'crypto'
import { existsSync } from 'fs'
import { copyFile, mkdir, open, readFile, rename, rm } from 'fs/promises'
import { homedir } from 'os'
import { basename, dirname, join } from 'path'
import { z } from 'zod'

/** Why the vault can't do something, in words for the person. */
export class VaultError extends Error {
  constructor(
    readonly reason: 'locked' | 'missing' | 'wrong-password' | 'damaged' | 'newer' | 'refused',
    message: string,
    /** Whether a damaged vault has a good second copy. */
    readonly secondCopy = false
  ) {
    super(message)
  }
}

const sealed = z.strictObject({ nonce: z.string(), box: z.string() })
const vaultFile = z.strictObject({
  format: z.literal('shopfloor-vault'),
  version: z.literal(1),
  /** The vault's own key, locked in two ways. */
  password: z.strictObject({
    work: z.strictObject({
      algorithm: z.literal('argon2id13'),
      // So that a changed file can't make it take forever
      passes: z.number().int().min(1).max(20),
      memoryBytes: z.number().int().min(8 * 1024 * 1024).max(1024 ** 3),
      salt: z.string()
    }),
    key: sealed
  }),
  system: z.string().optional(),
  content: sealed
})
export type VaultFile = z.infer<typeof vaultFile>

/** For all projects of this person. No run space can reach this folder. */
export const vaultPath = (): string => join(homedir(), '.shopfloor', 'vault.json')
/** The same again, for when a disk loses the first. */
const secondCopy = (path: string): string => `${path}.copy`

const hash = (file: VaultFile): string => createHash('sha256').update(JSON.stringify(file)).digest('hex')

export function parse(text: string): VaultFile {
  let raw: { check?: unknown; version?: unknown }
  try {
    raw = JSON.parse(text) as typeof raw
  } catch {
    throw new VaultError('damaged', 'The file is not complete.')
  }
  if (typeof raw?.version === 'number' && raw.version > 1) throw new VaultError('newer', 'This vault was made by a newer version of Shopfloor. Update Shopfloor to open it. Nothing was changed.')
  const { check, ...rest } = raw ?? {}
  const file = vaultFile.safeParse(rest)
  // Tells a damaged file from a wrong password. It is no protection: the encryption is.
  if (!file.success || hash(file.data) !== check) throw new VaultError('damaged', 'Something in the file changed.')
  return file.data
}

const read = async (path: string): Promise<VaultFile> => parse(await readFile(path, 'utf8'))

export async function readVault(path: string): Promise<VaultFile> {
  try {
    return await read(path)
  } catch (err) {
    const missing = (err as NodeJS.ErrnoException).code === 'ENOENT'
    if (missing && !existsSync(secondCopy(path))) throw new VaultError('missing', 'There is no vault yet.')
    if (!missing && !(err instanceof VaultError && err.reason === 'damaged')) throw err
    const second = await read(secondCopy(path)).then(() => true, () => false)
    throw new VaultError(
      'damaged',
      second
        ? 'The file of the vault is damaged, but its second copy is good. Choose Use the second copy to go on. The damaged file is kept.'
        : `The file of the vault is damaged, and so is its second copy. Nothing was changed. If you have a backup of ${path}, put it back.`,
      second
    )
  }
}

export const vaultExists = (path: string): boolean => existsSync(path) || existsSync(secondCopy(path))

/** Written beside it first and then put in its place, so that there is always a whole file. */
export async function write(path: string, text: string): Promise<void> {
  const next = join(dirname(path), `.${basename(path)}-${randomBytes(4).toString('hex')}`)
  try {
    const handle = await open(next, 'wx', 0o600)
    try {
      await handle.writeFile(text)
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(next, path)
  } catch (err) {
    await rm(next, { force: true })
    throw err
  }
}

export function toText(file: VaultFile): string {
  const text = JSON.stringify({ ...file, check: hash(vaultFile.parse(file)) }, null, 2)
  // Never leaves a file that can't be read again
  parse(text)
  return text
}

/** Both copies hold the same, so an old password or a deleted secret isn't left in one of them. */
export async function writeVault(path: string, file: VaultFile): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const text = toText(file)
  await write(path, text)
  await write(secondCopy(path), text)
}

export async function useSecondCopy(path: string): Promise<void> {
  const file = await read(secondCopy(path))
  if (existsSync(path)) await copyFile(path, `${path}.damaged-${new Date().toISOString().replace(/[:.]/g, '-')}`)
  await writeVault(path, file)
}
