import { spawn as ptySpawn } from 'node-pty'
import type { AgentMessage } from '../../shared/provider-types'

export function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\r/g, '')
}

export interface PtyOptions {
  exe: string
  args: string[]
  cwd: string
  stdinPayload?: string
}

export async function* spawnPtyAndStream(opts: PtyOptions): AsyncGenerator<AgentMessage> {
  const { exe, args, cwd, stdinPayload } = opts
  const queue: string[] = []
  let finished = false
  let resolver: (() => void) | null = null

  const proc = ptySpawn(exe, args, { name: 'xterm-color', cols: 220, rows: 50, cwd })

  proc.onData((data: string) => {
    const stripped = stripAnsi(data)
    if (stripped !== '') {
      queue.push(stripped)
      if (resolver != null) {
        const r = resolver
        resolver = null
        r()
      }
    }
  })

  proc.onExit(() => {
    finished = true
    if (resolver != null) {
      const r = resolver
      resolver = null
      r()
    }
  })

  if (stdinPayload != null) {
    proc.write(stdinPayload + '\n')
  }

  try {
    while (true) {
      if (queue.length > 0) {
        const item = queue.shift()
        if (item !== undefined) {
          yield { type: 'token', content: item, timestamp: Date.now() }
        }
      } else if (finished) {
        break
      } else {
        await new Promise<void>((r) => { resolver = r })
      }
    }
  } finally {
    proc.kill()
  }
}
