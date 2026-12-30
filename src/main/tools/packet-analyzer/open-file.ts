import { closeSync, fstatSync, openSync, readSync } from 'fs'
import { basename } from 'path'
import { CaptureSession, type ClosableSource } from '../../../shared/capture/session'

/** Packets are small and are mostly read one after the other. */
const AHEAD = 512 * 1024

function fileSource(path: string): ClosableSource {
  const file = openSync(path, 'r')
  const { size } = fstatSync(file)
  let window: { at: number; bytes: Uint8Array } = { at: 0, bytes: new Uint8Array(0) }
  const take = (at: number, length: number): Uint8Array => {
    const bytes = new Uint8Array(Math.max(0, Math.min(length, size - at)))
    let got = 0
    while (got < bytes.length) {
      const n = readSync(file, bytes, got, bytes.length - got, at + got)
      if (n === 0) break
      got += n
    }
    return bytes.subarray(0, got)
  }
  return {
    size,
    read: (at, length) => {
      if (length > AHEAD / 4) return take(at, length)
      if (at < window.at || at + length > window.at + window.bytes.length) window = { at, bytes: take(at, AHEAD) }
      return window.bytes.subarray(at - window.at, at - window.at + length)
    },
    close: () => closeSync(file)
  }
}

export const openCaptureFile = (path: string): CaptureSession => new CaptureSession(fileSource(path), { name: basename(path), path })
