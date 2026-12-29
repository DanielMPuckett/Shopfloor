// Says how big the installed Linux app is, and warns when it has grown by more than
// 10 percent. Run `pnpm exec electron-builder --linux dir` first.
import { lstatSync, readdirSync } from 'fs'
import { join } from 'path'

/** The size in MB when somebody last looked at it. Change it when the app has a good reason to be bigger. */
const EXPECTED = 642
const APP = join(import.meta.dirname, '../release/linux-unpacked')

function sizeOf(path) {
  const stats = lstatSync(path)
  if (!stats.isDirectory()) return stats.size
  return readdirSync(path).reduce((total, name) => total + sizeOf(join(path, name)), 0)
}

const megabytes = Math.round(sizeOf(APP) / 1024 / 1024)
const growth = Math.round((megabytes / EXPECTED - 1) * 100)
console.log(`The installed app takes ${megabytes} MB. Expected: ${EXPECTED} MB.`)
if (megabytes > EXPECTED * 1.1) {
  const message = `The installed app grew by ${growth} percent, from ${EXPECTED} to ${megabytes} MB. See "Size of the app" in docs/MAINTENANCE.md.`
  // GitHub shows this form as a warning on the pull request.
  console.log(process.env.GITHUB_ACTIONS === 'true' ? `::warning title=Bigger app::${message}` : message)
}
