import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'
import { homedir, tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseRunSpace, type RunSpaceLimits, type RunSpaceResult } from '../../../shared/run-space'
import { restoreSnapshot, saveSnapshot } from '../snapshots'
import { runInSpace } from '../run-space'
import { setUpWindows, windows } from '../windows'

// The same as the tests for the other systems, in the words of cmd.exe. They
// add an account to Windows, so they run only on GitHub's computers.
describe.runIf(process.platform === 'win32' && process.env['CI'] != null)('a command in a run space on Windows', () => {
  let project: string
  let server: Server
  let port: number
  let requests = 0
  const secret = join(homedir(), 'run-space-secret.txt')

  beforeAll(async () => {
    project = realpathSync.native(mkdtempSync(join(tmpdir(), 'run-space-test-')))
    writeFileSync(join(project, 'shopfloor.yaml'), 'version: 1')
    writeFileSync(join(project, 'readme.txt'), 'a project')
    mkdirSync(join(project, 'docs'))
    writeFileSync(secret, 'the secret')
    server = createServer((_request, response) => {
      requests++
      response.end('reached')
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    port = (server.address() as AddressInfo).port
    expect(await windows.problem()).toContain('set up once')
    await setUpWindows()
    expect(await windows.problem()).toBeNull()
  }, 120_000)
  afterAll(() => {
    server?.close()
    rmSync(secret, { force: true })
    rmSync(project, { recursive: true, force: true })
  })

  const run = async (command: string, over: Partial<RunSpaceLimits> = {}, input = ''): Promise<RunSpaceResult & { output: string }> => {
    let output = ''
    const began = Date.now()
    const result = await runInSpace({ command, cwd: project, input, limits: { ...parseRunSpace(undefined), ...over }, onOutput: (text) => (output += text) })
    console.info(command.slice(0, 60), `${Date.now() - began} ms`, output.slice(0, 500))
    return { ...result, output }
  }

  it('PROBE', async () => {
    writeFileSync(join(project, 'in.js'), "process.stdin.on('data', (d) => console.log('got ' + d)).on('end', () => console.log('end')).on('error', (e) => console.log('err', e.code)); console.log('tty', process.stdin.isTTY, process.stdin.constructor.name)")
    await run('node in.js', {}, 'given')
    await run('findstr "^"', {}, 'given\r\n')
    await run('sort', {}, 'given\r\n')
    await run('(findstr "^"& echo b) < readme.txt')
    await run('node -p "1"')
    await run('dir /a /b& dir /a /b ..')
    const t = Date.now()
    console.info(readdirSync(project), readdirSync(homedir()).filter((n) => n.startsWith('.')), Date.now() - t)
  }, 240_000)

  it('works in the project, and ends with its exit code', async () => {
    const { exitCode, output } = await run('type readme.txt& echo changed> new.txt& sort& exit 7', {}, 'given')
    expect(output).toContain('a project')
    expect(output).toContain('given')
    expect(exitCode).toBe(7)
    expect(readFileSync(join(project, 'new.txt'), 'utf8')).toBe('changed\r\n')
  }, 120_000)

  it('can’t read a forbidden file or reach a forbidden address', async () => {
    writeFileSync(
      join(project, 'break-out.js'),
      `const fs = require('fs'), http = require('http'), net = require('net')
      try { console.log(fs.readFileSync(${JSON.stringify(secret)}, 'utf8')) } catch (err) { console.log('file', err.code) }
      try { fs.writeFileSync(${JSON.stringify(join(homedir(), 'new.txt'))}, 'x') } catch (err) { console.log('write', err.code) }
      net.connect(${port}, '127.0.0.1').on('connect', () => console.log('reached')).on('error', (err) => {
        console.log('direct', err.code)
        const via = new URL(process.env.HTTP_PROXY)
        const auth = 'Basic ' + Buffer.from(decodeURIComponent(via.username) + ':' + via.password).toString('base64')
        http.get({ host: via.hostname, port: via.port, path: 'http://127.0.0.1:${port}/', headers: { 'Proxy-Authorization': auth } }, (r) => {
          console.log('proxy', r.statusCode)
          r.resume()
        })
      })`
    )
    const { output, blocked, gaps } = await run('node break-out.js')
    expect(output).toMatch(/^file (EPERM|EACCES)\nwrite (EPERM|EACCES)\ndirect E\w+\nproxy 403\n$/)
    expect(requests).toBe(0)
    expect(blocked).toMatchObject([{ kind: 'network', target: `127.0.0.1:${port}` }])
    expect(gaps).toHaveLength(2)
  }, 120_000)

  it('changes only what it may, and not its own limits', async () => {
    await run('echo x> readme.txt& echo x> docs\\new.txt', { read: ['.'], write: ['docs'] })
    expect(existsSync(join(project, 'docs/new.txt'))).toBe(true)
    expect(readFileSync(join(project, 'readme.txt'), 'utf8')).toBe('a project')
    await run('echo x> shopfloor.yaml& del shopfloor.yaml& ren shopfloor.yaml old.yaml')
    expect(readFileSync(join(project, 'shopfloor.yaml'), 'utf8')).toBe('version: 1')
  }, 120_000)

  it('gets an empty home of its own and no variables of the person', async () => {
    process.env['MY_API_KEY'] = 'sk-secret'
    const { output } = await run('set& dir /b "%HOME%"& echo x> "%HOME%\\note.txt"')
    delete process.env['MY_API_KEY']
    expect(output).not.toContain('sk-secret')
    expect((await run('dir /s /b "%TEMP%\\..\\.."')).output).not.toContain('note.txt')
  }, 120_000)

  it('is stopped at its limits', async () => {
    writeFileSync(join(project, 'big.js'), 'const a = []; setInterval(() => a.push(Buffer.alloc(2e7, 1)), 20)')
    expect(await run('node big.js', { memory_mb: 300 })).toMatchObject({ stoppedBy: 'memory', exitCode: null })
    writeFileSync(join(project, 'late.js'), "setTimeout(() => require('fs').writeFileSync('late.txt', 'x'), 8000)")
    expect((await run('node late.js', { minutes: 0.05 })).stoppedBy).toBe('time')
    await new Promise((resolve) => setTimeout(resolve, 8000))
    expect(existsSync(join(project, 'late.txt'))).toBe(false)
  }, 120_000)

  it('leaves files that a snapshot can put back', async () => {
    const place = { cwd: project, limits: parseRunSpace(undefined) }
    await saveSnapshot(place, 'clean')
    await run('echo x> readme.txt& mkdir a\\b& echo y> a\\b\\c.txt')
    await restoreSnapshot(place, 'clean')
    expect(readFileSync(join(project, 'readme.txt'), 'utf8')).toBe('a project')
    expect(existsSync(join(project, 'a'))).toBe(false)
  }, 120_000)
})
