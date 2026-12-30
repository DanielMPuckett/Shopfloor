import { setUpWindows, windows } from '../run-space/windows'

/**
 * Prepares Windows for the tests of the run space, before any of them starts.
 * It adds an account, so only on GitHub's computers.
 */
export async function setup(): Promise<void> {
  if (process.platform !== 'win32' || process.env['CI'] == null) return
  const before = await windows.problem()
  if (before == null) return
  if (!before.includes('set up once')) throw new Error(before)
  await setUpWindows()
  const after = await windows.problem()
  if (after != null) throw new Error(after)
}
