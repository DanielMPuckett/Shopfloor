import { EXAMPLE_NAME, exampleCapture } from '@shared/capture/example'
import { CaptureSession, finish } from '@shared/capture/session'
import { sourceOf } from '@shared/capture/testing'
import type { CapturesApi } from '@shared/captures'

/** The real reading of captures, without a file or another thread. */
export function testCaptures(files: Record<string, Uint8Array>): CapturesApi {
  const open = new Map<string, CaptureSession>()
  const get = (id: string): CaptureSession => {
    const session = open.get(id)
    if (session == null) throw new Error('This capture was closed.')
    return session
  }
  const openIt = async (id: string, path: string, bytes: Uint8Array): ReturnType<CapturesApi['open']> => {
    const session = new CaptureSession({ ...sourceOf(bytes), close: () => undefined }, { name: path, path: `/demo/${path}` })
    open.set(id, session)
    return finish(session.read())
  }
  return {
    list: async () => Object.entries(files).map(([path, { length }]) => ({ file: { path }, name: path, bytes: length, at: '2026-01-01T10:00:00Z' })),
    open: (_project, id, { path }) => openIt(id, path, files[path]),
    sample: (_project, id) => openIt(id, EXAMPLE_NAME, exampleCapture()),
    pick: async () => null,
    recordSetup: async () => ({ cards: [{ id: 'Wi-Fi', address: '192.168.1.20', isInternal: false }, { id: 'lo', address: '127.0.0.1', isInternal: true }], missing: null, asksPassword: true }),
    record: async () => null,
    stopRecording: async () => undefined,
    talks: async (id, from, count) => get(id).talks(from, count),
    view: async (id, spec) => get(id).view(spec),
    more: async (id, view) => get(id).more(view),
    rows: async (id, view, from, count) => get(id).rows(view, from, count),
    packet: async (id, no) => get(id).packet(no),
    find: async (id, view, no) => get(id).find(view, no),
    follow: async (id, talk) => get(id).follow(talk),
    evidence: async () => { throw new Error('Not in a test') },
    item: async () => { throw new Error('Not in a test') },
    close: async (id) => void open.delete(id)
  }
}
