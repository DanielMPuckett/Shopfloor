import * as React from 'react'
import { errorReason } from './error-reason'

export type SaveState = { kind: 'saved' } | { kind: 'saving' } | { kind: 'failed'; reason: string }

export interface Autosave {
  state: SaveState
  /** Saves a little later. A newer save with the same key takes the place of one that is still waiting. */
  queue: (key: string, save: () => Promise<unknown>) => void
  /** Forgets the waiting saves whose key starts with this, for something that was just removed. */
  drop: (start: string) => void
  /** Saves everything now. False when something could not be saved; it stays queued for another try. */
  flush: () => Promise<boolean>
}

/** Saves what the person types, one call at a time and in the order it was first changed. */
export function useAutosave(delay = 400): Autosave {
  const [state, setState] = React.useState<SaveState>({ kind: 'saved' })
  const waiting = React.useRef(new Map<string, () => Promise<unknown>>())
  const timer = React.useRef<ReturnType<typeof setTimeout>>()
  const running = React.useRef<Promise<boolean>>(Promise.resolve(true))

  const flush = React.useCallback((): Promise<boolean> => {
    clearTimeout(timer.current)
    const saveAll = async (): Promise<boolean> => {
      for (let next = waiting.current.entries().next(); next.done !== true; next = waiting.current.entries().next()) {
        const [key, save] = next.value
        waiting.current.delete(key)
        try {
          await save()
        } catch (err) {
          // Back to the front, unless there is a newer one by now
          const newer = waiting.current.get(key)
          waiting.current.delete(key)
          waiting.current = new Map([[key, newer ?? save], ...waiting.current])
          setState({ kind: 'failed', reason: errorReason(err, 'It could not be saved.') })
          return false
        }
      }
      setState({ kind: 'saved' })
      return true
    }
    running.current = running.current.then(saveAll)
    return running.current
  }, [])

  const queue = React.useCallback(
    (key: string, save: () => Promise<unknown>): void => {
      waiting.current.set(key, save)
      setState({ kind: 'saving' })
      clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush(), delay)
    },
    [delay, flush]
  )

  const drop = React.useCallback((start: string): void => {
    for (const key of [...waiting.current.keys()]) if (key.startsWith(start)) waiting.current.delete(key)
  }, [])

  React.useEffect(() => {
    const saveNow = (): void => void flush()
    window.addEventListener('pagehide', saveNow)
    return () => {
      window.removeEventListener('pagehide', saveNow)
      saveNow()
    }
  }, [flush])

  return { state, queue, drop, flush }
}
