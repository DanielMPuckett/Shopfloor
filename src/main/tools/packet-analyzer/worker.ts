import { parentPort, workerData } from 'worker_threads'
import type { CaptureSession, Steps } from '../../../shared/capture/session'
import { openCaptureFile } from './open-file'

// ---------------------------------------------------------------------------
// The thread that has one open capture, so that the app answers while a large
// one is read. open-captures.ts is on the other side.
// ---------------------------------------------------------------------------

export interface Ask {
  n: number
  method: 'read' | 'talks' | 'view' | 'more' | 'rows' | 'packet' | 'find' | 'follow' | 'talk'
  args: unknown[]
}
export type Reply = { n: number; result: unknown } | { n: number; error: string } | { done: number }

const port = parentPort
if (port != null) {
  let session: CaptureSession | null = null

  const run = async ({ method, args }: Ask): Promise<unknown> => {
    session ??= openCaptureFile(String(workerData))
    const answer = (session[method] as (...given: unknown[]) => unknown).apply(session, args)
    if (method !== 'read') return answer
    const steps = answer as Steps<unknown>
    for (;;) {
      const step = steps.next()
      if (step.done === true) return step.value
      port.postMessage({ done: step.value } satisfies Reply)
      // Lets other questions in between
      await new Promise((resolve) => setImmediate(resolve))
    }
  }
  port.on('message', (ask: Ask) => {
    run(ask).then(
      (result) => port.postMessage({ n: ask.n, result } satisfies Reply),
      (err: unknown) => port.postMessage({ n: ask.n, error: err instanceof Error ? err.message : String(err) } satisfies Reply)
    )
  })
}
