import { execFile, execFileSync } from 'child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { join, dirname } from 'path'
import { promisify } from 'util'
import { it } from 'vitest'
import { showFolders } from './src/main/run-space/windows'
const run = promisify(execFile)
const say = (...t: unknown[]): void => void process.stdout.write(`PROBE ${t.map(String).join(' ')}\n`)
async function meanwhile(name: string, act: () => Promise<unknown>): Promise<void> {
  let going = true
  let slowest = 0
  const loop = (async () => {
    while (going) {
      const at = Date.now()
      const dir = mkdtempSync(join(tmpdir(), 'g-'))
      await run('git', ['-C', dir, 'init', '-q'])
      slowest = Math.max(slowest, Date.now() - at)
    }
  })()
  const at = Date.now()
  await act()
  const took = Date.now() - at
  going = false
  await loop
  say(name, 'took', took, 'slowest git init', slowest)
}
it('probe', async () => {
  const sid = 'S-1-5-32-546'
  const base = mkdtempSync(join(tmpdir(), 'many-'))
  for (let i = 0; i < 40; i++) { mkdirSync(join(base, `d${i}`)); for (let j = 0; j < 250; j++) writeFileSync(join(base, `d${i}`, `f${j}`), 'x') }
  const folders: string[] = []
  for (let up = tmpdir().replace('RUNNER~1', 'runneradmin'); up.length > homedir().length; up = dirname(up)) folders.unshift(up)
  say('home', homedir(), 'folders', folders.join(' | '))
  await meanwhile('nothing', () => new Promise((r) => setTimeout(r, 5000)))
  for (const f of folders) say('before', execFileSync('icacls', [f]).toString())
  await meanwhile('new way', () => showFolders(sid, folders))
  for (const f of folders) say('after new', execFileSync('icacls', [f]).toString())
  say('child', execFileSync('icacls', [join(base, 'd1', 'f1')]).toString())
  for (const f of folders) await meanwhile(`icacls remove ${f}`, () => run('icacls', [f, '/remove', `*${sid}`]))
  for (const f of folders) await meanwhile(`icacls grant ${f}`, () => run('icacls', [f, '/grant', `*${sid}:(RA,S)`]))
  for (const f of folders) await run('icacls', [f, '/remove', `*${sid}`])
})
