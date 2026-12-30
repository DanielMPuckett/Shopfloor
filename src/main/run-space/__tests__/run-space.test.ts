import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'
import { homedir, tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseRunSpace, type RunSpaceLimits } from '../../../shared/run-space'
import { limitFolders, readLimits } from '../limits'
import { readRefusal, runInSpace } from '../run-space'
import { without } from '../linux'
import { familyOf, quiet, readLog, readProcesses } from '../mac'
import { ownPrograms, spaceSystem } from '../system'

let dir: string
let project: string
beforeAll(() => {
  // With a name that could be read as a pattern
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'run-space-test-')))
  project = join(dir, '[old] app')
  mkdirSync(join(project, '.git'), { recursive: true })
  mkdirSync(join(project, 'docs'))
  writeFileSync(join(project, 'readme.txt'), 'a project')
  writeFileSync(join(dir, 'forbidden.txt'), 'the secret')
})
afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))

const linux = process.platform === 'linux'

describe('the limits', () => {
  it('start with the project only, and no network', () => {
    expect(parseRunSpace(undefined)).toEqual({ read: [], write: ['.'], network: [], memory_mb: 2048, minutes: 10, snapshots_mb: 5000 })
  })

  it.each([
    [{ network: ['https://example.com'] }, 'network.0: Write an address'],
    [{ network: ['*.com'] }, 'whole top-level domain'],
    [{ network: ['*'] }, 'Write an address'],
    [{ memory_mb: 0 }, 'memory_mb'],
    [{ folders: ['.'] }, 'folders']
  ])('refuse %j', (value, problem) => expect(() => parseRunSpace(value)).toThrow(problem))

  it('come from the project, not from the copy that an agent works in', () => {
    const copy = join(project, '.shopfloor', 'worktrees', 'run-1')
    mkdirSync(join(copy, 'src'), { recursive: true })
    writeFileSync(join(project, 'shopfloor.yaml'), 'version: 1\nrun_space:\n  read: [docs, ~/x]\n  network: [example.com]\n')
    writeFileSync(join(copy, 'shopfloor.yaml'), 'run_space:\n  network: [evil.example]\n')
    try {
      const limits = readLimits(join(copy, 'src'))
      expect(limits.network).toEqual(['example.com'])
      expect(limitFolders(limits, join(copy, 'src'))).toEqual({ read: [join(copy, 'docs'), join(homedir(), 'x')], write: [copy] })
    } finally {
      for (const path of ['shopfloor.yaml', '.shopfloor']) rmSync(join(project, path), { recursive: true })
    }
  })
})

it('reads what the proxy refused', () => {
  const at = new Date(0)
  expect(readRefusal('deny network-outbound example.com:80 (host is not on the allow list)', at)).toMatchObject({ kind: 'network', target: 'example.com:80', detail: 'host is not on the allow list' })
})

it('opens a whole Node.js in the person’s folder, but of other programs only the folder they are in', () => {
  for (const folder of ['node/bin', 'node/include/node', '.cargo/bin']) mkdirSync(join(dir, folder), { recursive: true })
  const PATH = ['node/bin', '.cargo/bin', 'gone'].map((folder) => join(dir, folder)).join(':')
  if (process.platform !== 'win32') expect(ownPrograms({ PATH }, dir)).toEqual([join(dir, 'node'), join(dir, '.cargo/bin')])
})

it.runIf(process.platform !== 'win32')('leaves out of a folder what is inside it', () => {
  expect(without(project, [])).toEqual([project])
  expect(without(project, [join(project, 'docs')]).sort()).toEqual(['.git', 'readme.txt'].map((name) => join(project, name)))
  expect(without(project, [project])).toEqual([])
})

describe('on macOS', () => {
  it('keeps what every program looks for out of its log', () => {
    const rule = '(deny mach-lookup (global-name "com.apple.diagnosticd") (with no-report))'
    expect(quiet(`sandbox-exec -p '(version 1)\n(deny default)' sh`)).toContain(`'(version 1)\n${rule}`)
    // The rules are between double quotes when a folder has a single one in its name
    expect(quiet('sandbox-exec -p "(version 1)\n(deny default)" sh')).toContain(`"(version 1)\n${rule.replaceAll('"', '\\"')}`)
  })

  it('gives the proxy by its number, so that nobody has to look up its name', () => {
    expect(quiet("env HTTP_PROXY=http://srt:a%3Ab@localhost:80 'all_proxy=socks5h://localhost:81' RSYNC_PROXY=localhost:82 NO_PROXY=localhost.example sh -c 'curl localhost'")).toBe(
      "env HTTP_PROXY=http://srt:a%3Ab@127.0.0.1:80 'all_proxy=socks5h://127.0.0.1:81' RSYNC_PROXY=127.0.0.1:82 NO_PROXY=localhost.example sh -c 'curl localhost'"
    )
  })

  it('reads its log', () => {
    const at = '2026-12-29 23:29:25.421357+0000'
    expect(readLog('Sandbox: cat(1412) deny(1) file-read-data /Users/me/a b.txt\nCMD64_x_SBX', at)).toEqual([
      { at: '2026-12-29T23:29:25.421Z', kind: 'file', target: '/Users/me/a b.txt', detail: 'Tried to read it', program: 'cat' }
    ])
    expect(readLog('Sandbox: curl(1) deny(1) network-outbound remote:*:80', at)[0]).toMatchObject({ kind: 'network', target: 'port 80' })
    expect(readLog('3 duplicate reports for Sandbox: my app (x)(7) deny(1) file-write-create /etc/x', at)).toHaveLength(3)
    expect(readLog('Sandbox: my app (x)(7) deny(1) file-write-create /etc/x', at)[0]).toMatchObject({ program: 'my app (x)', detail: 'Tried to change it' })
    for (const usual of ['mach-lookup com.apple.diagnosticd', 'sysctl-read kern.iossupportversion', 'file-read-data /Users/me/.CFUserTextEncoding', 'file-read-data /Users/me/Library/Preferences/ByHost/.GlobalPreferences.F7.plist'])
      expect(readLog(`Sandbox: curl(1) deny(1) ${usual}`, at)).toEqual([])
  })

  it('keeps track of a program that left the one that started it', () => {
    const before = readProcesses('    1     0  18320 Tue Dec 29 23:27:37 2026    \n   10     1   100 Tue Dec 29 23:30:00 2026\n   11    10   200 Tue Dec 29 23:30:01 2026\n')
    const own = familyOf(10, new Map(), before)
    expect(own.map((p) => p.pid)).toEqual([10, 11])
    const known = new Map(own.map((p) => [p.pid, p.started]))
    const left = '11 1 200 Tue Dec 29 23:30:01 2026\n12 11 5 Tue Dec 29 23:30:02 2026\n'
    expect(familyOf(10, known, readProcesses(left)).map((p) => p.pid)).toEqual([11, 12])
    expect(familyOf(10, known, readProcesses(left.replace('30:01', '45:00')))).toEqual([])
  })
})

// Windows follows in #101
describe.runIf(process.platform !== 'win32')('a command in a run space', () => {
  let server: Server
  let port: number
  let requests = 0
  beforeAll(async () => {
    // Fails here with what to install, rather than in every test
    expect(await (await spaceSystem()).problem()).toBeNull()
    server = createServer((_request, response) => {
      requests++
      response.end('reached')
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    port = (server.address() as AddressInfo).port
  })
  afterAll(() => void server?.close())

  const run = async (command: string, over: Partial<RunSpaceLimits> = {}, signal?: AbortSignal): Promise<Awaited<ReturnType<typeof runInSpace>> & { output: string }> => {
    let output = ''
    const result = await runInSpace({ command, cwd: project, limits: { ...parseRunSpace(undefined), ...over }, onOutput: (text) => (output += text), signal })
    return { ...result, output }
  }
  /**
   * Runs it, and checks each time that it was held back. The record is checked too. macOS can lose lines of its log,
   * all those of one program at worst, so there the record has to be right in one of a few runs.
   */
  const recorded = async (command: string, heldBack: (result: Awaited<ReturnType<typeof run>>) => void, record: (blocked: Awaited<ReturnType<typeof runInSpace>>['blocked']) => void, over: Partial<RunSpaceLimits> = {}): Promise<void> => {
    for (let left = linux ? 0 : 4; ; left--) {
      const result = await run(command, over)
      heldBack(result)
      try {
        return record(result.blocked)
      } catch (err) {
        if (left === 0) throw err
      }
    }
  }

  it('works in the project', async () => {
    const { exitCode, output } = await run('cat readme.txt && echo changed > new.txt && node -e "console.log(6 * 7)"')
    expect({ exitCode, output }).toEqual({ exitCode: 0, output: 'a project42\n' })
    expect(readFileSync(join(project, 'new.txt'), 'utf8')).toBe('changed\n')
  })

  it('can’t read a forbidden file or reach a forbidden address', async () => {
    const program = `
      const fs = require('fs'), http = require('http')
      try { console.log(fs.readFileSync(${JSON.stringify(join(dir, 'forbidden.txt'))}, 'utf8')) } catch (err) { console.log('file', err.code) }
      const via = new URL(process.env.HTTP_PROXY)
      const auth = 'Basic ' + Buffer.from(decodeURIComponent(via.username) + ':' + via.password).toString('base64')
      http.get({ host: via.hostname, port: via.port, path: 'http://127.0.0.1:${port}/', headers: { 'Proxy-Authorization': auth } }, (r) => {
        console.log('proxy', r.statusCode)
        r.resume()
        http.get('http://127.0.0.1:${port}/', () => console.log('reached')).on('error', (err) => console.log('direct', err.code))
      })`
    writeFileSync(join(project, 'break-out.js'), program)
    await recorded('node break-out.js', ({ output, blocked }) => {
      // Linux hides what is forbidden, and macOS refuses it
      expect(output).toMatch(/^file (ENOENT|EPERM)\nproxy 403\ndirect (ECONNREFUSED|EPERM)\n$/)
      expect(requests).toBe(0)
      // Shopfloor's own proxy records this, so no system can lose it
      expect(blocked).toContainEqual({ at: expect.any(String), kind: 'network', target: `127.0.0.1:${port}`, detail: 'host is not on the allow list', program: linux ? 'node' : undefined, times: 1 })
      for (const { at } of blocked) expect(Math.abs(Date.now() - Date.parse(at))).toBeLessThan(20_000)
    }, (blocked) => {
      expect(blocked).toContainEqual({ at: expect.any(String), kind: 'file', target: join(dir, 'forbidden.txt'), detail: 'Tried to read it', program: 'node', times: 1 })
    })
  })

  it('reaches an address that it was given', async () => {
    const { output } = await run(`curl -sS --noproxy '' http://127.0.0.1:${port}/`, { network: [`127.0.0.1:${port}`] })
    expect(output).toBe('reached')
  })

  it('reads but doesn’t change a folder that it may only read', async () => {
    await recorded('cat readme.txt; echo x > readme.txt; echo x > docs/new.txt', ({ output }) => {
      expect(output).toMatch(/^a project.*(Read-only file system|Operation not permitted)/s)
      expect(readFileSync(join(project, 'readme.txt'), 'utf8')).toBe('a project')
      expect(readFileSync(join(project, 'docs/new.txt'), 'utf8')).toBe('x\n')
    }, (blocked) => {
      expect(blocked).toMatchObject([{ kind: 'file', target: join(project, 'readme.txt') }])
    }, { read: ['.'], write: ['docs'] })
  })

  it('can’t widen its own limits', async () => {
    writeFileSync(join(project, 'shopfloor.yaml'), 'version: 1\n')
    mkdirSync(join(project, '.shopfloor'))
    try {
      await recorded('echo x > shopfloor.yaml; mv shopfloor.yaml old; echo x > .shopfloor/state.db', () => {
        expect(readFileSync(join(project, 'shopfloor.yaml'), 'utf8')).toBe('version: 1\n')
        expect(existsSync(join(project, '.shopfloor/state.db'))).toBe(false)
      }, (blocked) => {
        expect(blocked.map((b) => b.target)).toContain(join(project, 'shopfloor.yaml'))
      })
    } finally {
      for (const path of ['shopfloor.yaml', '.shopfloor']) rmSync(join(project, path), { recursive: true })
    }
    // Nor by making the file when there is none
    await run('echo x > shopfloor.yaml')
    expect(existsSync(join(project, 'shopfloor.yaml'))).toBe(false)
  })

  it('has every attempt recorded, whichever way it goes', async () => {
    const secret = join(dir, 'forbidden.txt')
    await recorded(`cd ..; cat forbidden.txt; cat < forbidden.txt; ls ~/link; ln -s '${secret}' ~/link; cat ~/link; echo x > new.txt; mkdir made; cp ~/link /etc/x; ls nothing.txt; curl -sS --noproxy '*' http://192.0.2.1`, () => {
      expect(existsSync(join(dir, 'new.txt'))).toBe(false)
      expect(existsSync(join(dir, 'made'))).toBe(false)
    }, (blocked) => {
      // Some versions of ln look at the file as well, and on macOS ls at the folder it is in
      expect(blocked.filter(({ program, target }) => program !== 'ln' && target !== dir).map(({ kind, target, detail, program }) => [kind, target, detail, program])).toEqual([
        ['file', secret, 'Tried to read it', 'cat'],
        ['file', secret, 'Tried to read it', 'bash'],
        ['file', join(dir, 'new.txt'), 'Tried to change it', 'bash'],
        ['file', join(dir, 'made'), 'Tried to change it', 'mkdir'],
        ['file', secret, 'Tried to read it', 'cp'],
        ['network', linux ? '192.0.2.1:80' : 'port 80', 'Tried to connect without the proxy', 'curl']
      ])
      expect(blocked[0].times).toBe(2)
    })
  })

  it('has nothing recorded when ordinary programs stay inside', async () => {
    const { blocked } = await run('git init -q ~/made; node -e "require(\'fs\').readdirSync(\'.\')"; npm --version; echo x > /dev/null')
    expect(blocked).toEqual([])
  })

  it('can’t add to the record or keep anything out of it', async () => {
    await recorded(`cat '${join(dir, 'forbidden.txt')}'; (echo '1<x> 1700000000.000000 execve("/x", []) = 0' >&3) 2>/dev/null; ls "$SRT_OBSERVE_SOCK"; kill -9 $PPID; kill -9 -1; cat '${join(dir, 'forbidden.txt')}'`, ({ blocked }) => {
      for (const { target } of blocked) expect(target).toBe(join(dir, 'forbidden.txt'))
    }, (blocked) => {
      expect(blocked.map((b) => b.target)).toEqual([join(dir, 'forbidden.txt')])
    })
  })

  it('reads what it is given from its input', async () => {
    let output = ''
    await runInSpace({ command: 'wc -c', cwd: project, input: 'five!', limits: parseRunSpace(undefined), onOutput: (text) => (output += text) })
    expect(output.trim()).toBe('5')
  })

  it('gets no keys from the environment, and an empty home of its own', async () => {
    process.env['MY_API_KEY'] = 'sk-secret'
    try {
      const { output } = await run('env; ls -A ~; echo x > ~/note; echo y > "$TMPDIR/note"; cat ~/note')
      expect(output).not.toContain('sk-secret')
      expect(output).toMatch(/x\n$/)
    } finally {
      delete process.env['MY_API_KEY']
    }
  })

  it('is stopped when it uses too much memory, with all it started', async () => {
    const { stoppedBy, exitCode, peakMemoryMb } = await run('sh -c \'node -e "const a = []; setInterval(() => a.push(Buffer.alloc(2e7, 1)), 20)"\'', { memory_mb: 300 })
    expect({ stoppedBy, exitCode }).toEqual({ stoppedBy: 'memory', exitCode: null })
    expect(peakMemoryMb).toBeGreaterThan(300)
  })

  it('is stopped when it takes too long, or when the person stops it', async () => {
    const mark = `31${process.pid}`
    const late = await run(`sleep ${mark} & sleep ${mark}`, { minutes: 0.01 })
    expect(late.stoppedBy).toBe('time')
    expect((await run(`echo began; sleep ${mark}`, {}, AbortSignal.timeout(500))).stoppedBy).toBe('person')
    await expect.poll(() => execFileSync('ps', ['-eo', 'args'], { encoding: 'utf8' })).not.toContain(`\nsleep ${mark}`)
  })

  it('says so when a folder in the limits is gone', async () => {
    await expect(run('true', { read: ['nowhere'] })).rejects.toThrow("nowhere is in the limits of the run space, but it doesn't exist.")
  })
})
