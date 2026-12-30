import { join } from 'path'
import { Worker } from 'worker_threads'
import type { CaptureSummary } from '../../../shared/captures'
import type { Ask, Reply } from './worker'

/** An open capture, which has a thread of its own. */
export class OpenCapture {
  summary: CaptureSummary | null = null
  private readonly worker: Worker
  private readonly waiting = new Map<number, { resolve: (value: never) => void; reject: (err: Error) => void }>()
  private n = 0
  private ended: Error | null = null

  constructor(readonly path: string, readonly project: string, onProgress: (done: number) => void) {
    this.worker = new Worker(join(__dirname, 'capture-worker.js'), { workerData: path })
    this.worker.on('message', (reply: Reply) => {
      if ('done' in reply) return onProgress(reply.done)
      const asked = this.waiting.get(reply.n)
      this.waiting.delete(reply.n)
      if ('error' in reply) asked?.reject(new Error(reply.error))
      else asked?.resolve(reply.result as never)
    })
    this.worker.on('error', (err) => this.end(err instanceof Error ? err : new Error(String(err))))
    this.worker.on('exit', () => this.end(new Error('This capture was closed.')))
  }

  async read(): Promise<CaptureSummary> {
    this.summary = await this.ask<CaptureSummary>('read')
    return this.summary
  }

  ask<T>(method: Ask['method'], ...args: unknown[]): Promise<T> {
    if (this.ended != null) return Promise.reject(this.ended)
    const n = this.n++
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(n, { resolve, reject })
      this.worker.postMessage({ n, method, args } satisfies Ask)
    })
  }

  private end(reason: Error): void {
    this.ended ??= reason
    for (const { reject } of this.waiting.values()) reject(this.ended)
    this.waiting.clear()
  }

  close(): void {
    this.end(new Error('This capture was closed.'))
    void this.worker.terminate()
  }
}
