import type { Source } from './file'
import { CaptureIndex } from './index-file'
import { pcapng, type PacketToWrite } from './write'

export const sourceOf = (bytes: Uint8Array): Source => ({ size: bytes.length, read: (at, length) => bytes.subarray(at, at + length) })

export function indexOf(packets: readonly PacketToWrite[] | Uint8Array): CaptureIndex {
  const index = new CaptureIndex(sourceOf(packets instanceof Uint8Array ? packets : pcapng(packets)))
  for (const _ of index.read());
  return index
}
