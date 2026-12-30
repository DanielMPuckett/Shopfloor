import cp from 'child_process'
import { syncBuiltinESMExports } from 'module'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { join } from 'path'
import { it } from 'vitest'
const log = join(tmpdir(), 'probe.log')
const say = (...t: unknown[]): void => appendFileSync(log, `PROBE ${t.map(String).join(' ')}\n`)
const t0 = Date.now()
const real = { spawn: cp.spawn, spawnSync: cp.spawnSync }
const show = (args: unknown): string => JSON.stringify(args)?.slice(0, 700)
cp.spawnSync = ((file: string, args: string[], o: { input?: string }) => {
  const at = Date.now()
  const r = real.spawnSync(file, args, o as never)
  say(at - t0, 'sync', Date.now() - at, 'ms', file.slice(-14), show(args), 'IN', show(o?.input ?? '').slice(0, 1500), 'OUT', String(r.stdout).slice(0, 300))
  return r
}) as never
cp.spawn = ((file: string, args: string[], o: never) => {
  const at = Date.now()
  const c = real.spawn(file, args, o)
  c.on('close', () => say(at - t0, 'async', Date.now() - at, 'ms', String(file).slice(-14), show(args)?.slice(0, 300)))
  return c
}) as never
syncBuiltinESMExports()
it('probe', async () => {
  mkdirSync(join(homedir(), '.shopfloor'), { recursive: true })
  for (const f of ['', '\\.shopfloor']) say('cacls', cp.execFileSync('cacls', [homedir() + f, '/S']).toString())
  const { runInSpace } = await import('./src/main/run-space/run-space')
  const { parseRunSpace } = await import('./src/shared/run-space')
  const project = realpathSync.native(mkdtempSync(join(tmpdir(), 'run-space-test-')))
  writeFileSync(join(project, 'shopfloor.yaml'), 'version: 1')
  // In another process, so that it goes on while this one is blocked
  const loop = join(tmpdir(), 'loop.cjs')
  writeFileSync(loop, `const cp=require('child_process'),fs=require('fs'),os=require('os'),p=require('path');for(;;){const at=Date.now();const d=fs.mkdtempSync(p.join(os.tmpdir(),'g-'));const made=Date.now()-at;cp.execFileSync('git',['-C',d,'init','-q']);const took=Date.now()-at;if(took>800)fs.appendFileSync(${JSON.stringify(log)},'PROBE '+(at-${t0})+' SLOW git '+took+' mkdir '+made+'\\n');cp.execFileSync(process.execPath,['-e','setTimeout(()=>0,200)'])}`)
  const other = real.spawn(process.execPath, [loop], { stdio: 'ignore' })
  for (let i = 1; i <= 2; i++) {
    const at = Date.now()
    say('--- run', i)
    const r = await runInSpace({ command: 'echo hi', cwd: project, input: '', env: {}, limits: parseRunSpace(undefined), onOutput: () => undefined })
    say('--- run', i, 'exit', r.exitCode, 'took', Date.now() - at)
  }
  other.kill()
  process.stdout.write(readFileSync(log, 'utf8'))
})
