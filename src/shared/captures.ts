import type { FileLink } from './item-types'
import type { PortItem } from './pipeline-types'
import type { PacketRow, ShownPacket } from './capture/read-packet'
import type { Followed } from './capture/follow'
import type { Trouble } from './capture/troubles'

// ---------------------------------------------------------------------------
// What the Packet analyzer's screen asks for. A capture can be larger than the
// memory of the computer, so the screen only ever gets the part that it shows.
// ---------------------------------------------------------------------------

/** A capture in the project's folder, or one that Shopfloor keeps for it. */
export interface CaptureEntry {
  file: Pick<FileLink, 'path' | 'in'>
  name: string
  bytes: number
  /** When it was last changed, as ISO text. */
  at: string
}

export interface CaptureSummary {
  name: string
  /** Where it is on this computer. */
  path: string
  format: 'pcap' | 'pcapng'
  bytes: number
  packets: number
  seconds: number
  /** When the first packet was recorded, as ISO text. */
  startedAt: string | null
  /** The cards it was recorded from, when the file names them. */
  cards: string[]
  /** Set when the end of the file couldn't be read. */
  problem?: string
  talks: number
  /** Conversations that did not work at all, and packets that were sent again. */
  failed: number
  repeats: number
}

/** One conversation: all packets between two sides. */
export interface TalkRow {
  talk: number
  a: string
  b: string
  protocol: string
  packets: number
  bytes: number
  /** Seconds since the start of the capture. */
  from: number
  to: number
  troubles: Trouble[]
}

/** Which packets to show. */
export interface ViewSpec {
  talk?: number
  /** Simple words or an expression, as in capture/filter.ts. */
  filter?: string
}

/** Packets near each other in time, in one lane of the timeline. */
export interface TimeMark {
  /** From 0, the start of the view, to 1, its end. */
  at: number
  packets: number
  hasProblem: boolean
  /** The first one: its place in the list, and its number. */
  row: number
  no: number
}

export interface CaptureView {
  /** To ask for its rows with. */
  view: number
  count: number
  /** From 0 to 1. Below 1, `more` goes on. */
  done: number
  /** Seconds since the start of the capture. */
  from: number
  to: number
  lanes: Array<{ protocol: string; packets: number; marks: TimeMark[] }>
}

/** An hour. A recorder that lost its app ends by itself then. */
export const MOST_SECONDS = 3600

export interface NetworkCard {
  /** Its name, as the system has it. */
  id: string
  address: string
  /** What stays inside this computer. */
  isInternal: boolean
}

export interface RecordSetup {
  /** The first one is the most likely. */
  cards: NetworkCard[]
  /** What has to be installed before it can record, or null. */
  missing: string | null
  /** The system asks for the password of an administrator, or for a yes. */
  asksPassword: boolean
}

export interface RecordAsk {
  card: string
  seconds: number
  /** Records only what goes to or comes from this address. */
  address?: string
}

export interface CapturesApi {
  list: (projectId: string) => Promise<CaptureEntry[]>
  /** `id` is chosen by the screen, and stands for the capture from then on. */
  open: (projectId: string, id: string, file: CaptureEntry['file']) => Promise<CaptureSummary>
  /** Asks for a file anywhere on the computer. Null when the person cancels. */
  pick: (projectId: string, id: string) => Promise<CaptureSummary | null>
  /** Puts the lesson's sample in Shopfloor's files of the project, and opens it. */
  sample: (projectId: string, id: string) => Promise<CaptureSummary>
  recordSetup: () => Promise<RecordSetup>
  /** Records, and then opens what it recorded. `mayRecord` is the person's word that they may. Null when it was stopped before it began. */
  record: (projectId: string, id: string, ask: RecordAsk & { mayRecord: boolean }) => Promise<CaptureSummary | null>
  /** Ends a recording, which is opened then. */
  stopRecording: (id: string) => Promise<void>
  talks: (id: string, from: number, count: number) => Promise<TalkRow[]>
  /** What it finds in a moment. A filter over many packets takes longer, and `more` goes on with it. */
  view: (id: string, spec: ViewSpec) => Promise<CaptureView>
  more: (id: string, view: number) => Promise<CaptureView>
  rows: (id: string, view: number, from: number, count: number) => Promise<PacketRow[]>
  packet: (id: string, no: number) => Promise<ShownPacket>
  /** Where a packet is in the list, or null when the filter leaves it out. */
  find: (id: string, view: number, no: number) => Promise<number | null>
  /** What the two sides of a conversation said. */
  follow: (id: string, talk: number) => Promise<Followed>
  /** The capture as an item for other tools. One from outside the project is copied first. */
  item: (id: string) => Promise<PortItem>
  /** One conversation as evidence: the capture, with what went wrong in words. */
  evidence: (id: string, talk: number) => Promise<PortItem>
  close: (id: string) => Promise<void>
}

export const CAPTURE_METHODS = ['list', 'open', 'pick', 'sample', 'recordSetup', 'record', 'stopRecording', 'talks', 'view', 'more', 'rows', 'packet', 'find', 'follow', 'item', 'evidence', 'close'] as const satisfies ReadonlyArray<keyof CapturesApi>

/** How far the reading of a capture is, from 0 to 1. Before that, whether it is recorded already. */
export interface CaptureProgress {
  id: string
  done: number
  isRecording?: boolean
}
