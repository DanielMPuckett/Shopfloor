import { closeSync, fstatSync, openSync, readSync } from 'fs'
import { basename } from 'path'
import { CaptureSession, type ClosableSource } from '../../../shared/capture/session'

function fileSource(path: string): ClosableSource {
  const file = openSync(path, 'r')
  return {
    size: fstatSync(file).size,
    read: (at, length) => {
      const bytes = Buffer.allocUnsafe(length)
      let got = 0
      while (got < length) {
        const n = readSync(file, bytes, got, length - got, at + got)
        if (n === 0) break
        got += n
      }
      return new Uint8Array(bytes.buffer, bytes.byteOffset, got)
    },
    close: () => closeSync(file)
  }
}

export const openCaptureFile = (path: string): CaptureSession => new CaptureSession(fileSource(path), { name: basename(path), path })
