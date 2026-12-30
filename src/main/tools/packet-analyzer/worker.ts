import { parentPort, workerData } from 'worker_threads'
import type { CaptureSession, Steps } from '../../../shared/capture/session'
import { openCaptureFile } from './open-file'

// ---------------------------------------------------------------------------
// The thread that has one open capture, so that the app answers while a large
// one is read. open-captures.ts is on the other side.
// ---------------------------------------------------------------------------

export interface Ask {
  n: number
  method: 'read' | 'talks' | 'view' | 'rows' | 'packet'
  args: unknown[]
}
export type Reply = { n: number; result: unknown } | { n: number; error: string } | { done: number }

const port = parentPort
if (port != null) {
  let session: CaptureSession | null = null
  /** The newest view that was asked for. Work on an older one stops. */
  let newest = -1

  const run = async ({ n, method, args }: Ask): Promise<unknown> => {
    session ??= openCaptureFile(String(workerData))
    const answer = (session[method] as (...given: unknown[]) => unknown).apply(session, args)
    if (method !== 'read' && method !== 'view') return answer
    const steps = answer as Steps<unknown>
    for (;;) {
      const step = steps.next()
      if (step.done === true) return step.value
      port.postMessage({ done: step.value } satisfies Reply)
      // Lets other questions in between
      await new Promise((resolve) => setImmediate(resolve))
      if (method === 'view' && n !== newest) throw new Error('Something else was asked for in the meantime.')
    }
  }
  port.on('message', (ask: Ask) => {
    if (ask.method === 'view') newest = ask.n
    run(ask).then(
      (result) => port.postMessage({ n: ask.n, result } satisfies Reply),
      (err: unknown) => port.postMessage({ n: ask.n, error: err instanceof Error ? err.message : String(err) } satisfies Reply)
    )
  })
}
