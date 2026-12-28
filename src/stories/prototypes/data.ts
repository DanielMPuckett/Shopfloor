/**
 * Made-up data for the three-tool prototype. Nothing here is a real capture,
 * circuit or measurement.
 */
import type { ToolInfo } from '@components/tools/toolInfo'
import { ALL_TOOLS } from './toolDocs'
import type { WorkItem } from '@components/items/ItemChip'

/** The three tools this prototype draws, under the short ids and names it uses. */
const DRAWN: Record<string, { id: string; name: string }> = {
  'packet-analyzer': { id: 'packets', name: 'Packet analyzer' },
  'schematic-editor': { id: 'schematic', name: 'Schematic editor' },
  'work-board-and-backlog': { id: 'board', name: 'Work board' }
}
const shortId = (id: string): string => DRAWN[id]?.id ?? id

/** Every planned tool, with what it takes and makes as written in docs/tools. */
export const TOOLS: readonly ToolInfo[] = ALL_TOOLS.map((t) => ({
  ...t,
  id: shortId(t.id),
  name: DRAWN[t.id]?.name ?? t.name,
  // The Work board can take anything, so it is always a likely next step. From there, the tools already in use come first
  worksWith: [...new Set([...(t.id === 'work-board-and-backlog' ? ['schematic', 'packets'] : ['board']), ...(t.worksWith ?? []).map(shortId)])]
}))

/** The tools with their own tab. */
export const DRAWN_TOOLS = ['packets', 'schematic', 'board'].flatMap((id) => TOOLS.filter((t) => t.id === id))

export interface Packet {
  no: number
  /** Seconds since the capture started. */
  t: number
  from: string
  to: string
  protocol: 'DHCP' | 'TCP' | 'MQTT' | 'DNS'
  info: string
  fields: ReadonlyArray<readonly [string, string]>
}

export interface Conversation {
  id: string
  name: string
  about: string
  failed: boolean
  packets: Packet[]
}

const NODE = '192.168.4.20'
const BROKER = '192.168.4.2'

/** One start-up of the sensor node: join, connect, then nothing. */
function startUp(offset: number, firstNo: number): Packet[] {
  const rows: Array<Omit<Packet, 'no' | 't'> & { dt: number }> = [
    { dt: 0, from: '0.0.0.0', to: 'Everyone', protocol: 'DHCP', info: 'Asks for an address', fields: [['Message', 'Discover'], ['Hardware address', '02:00:5e:10:00:20']] },
    { dt: 0.02, from: BROKER, to: NODE, protocol: 'DHCP', info: `Offers ${NODE}`, fields: [['Message', 'Offer'], ['Lease', '1 hour']] },
    { dt: 0.05, from: '0.0.0.0', to: 'Everyone', protocol: 'DHCP', info: `Accepts ${NODE}`, fields: [['Message', 'Request'], ['Address', NODE]] },
    { dt: 0.41, from: NODE, to: BROKER, protocol: 'TCP', info: 'Opens a connection', fields: [['Flags', 'SYN'], ['To port', '1883']] },
    { dt: 0.42, from: BROKER, to: NODE, protocol: 'TCP', info: 'Agrees', fields: [['Flags', 'SYN, ACK'], ['From port', '1883']] },
    { dt: 0.61, from: NODE, to: BROKER, protocol: 'MQTT', info: 'Signs in as greenhouse-node', fields: [['Message', 'Connect'], ['Client', 'greenhouse-node'], ['Keep alive', '60 s']] }
  ]
  return rows.map(({ dt, ...row }, i) => ({ ...row, no: firstNo + i, t: offset + dt }))
}

export const START_UPS = [0.4, 3.4, 6.5, 9.5]

export const CONVERSATIONS: Conversation[] = [
  {
    id: 'node',
    name: 'greenhouse-node and broker',
    about: '24 packets, starts over 3 times',
    failed: true,
    packets: START_UPS.flatMap((offset, i) => startUp(offset, i * 6 + 1))
  },
  {
    id: 'dns',
    name: 'laptop and router',
    about: '2 packets',
    failed: false,
    packets: [
      { no: 25, t: 2.1, from: '192.168.4.11', to: '192.168.4.1', protocol: 'DNS', info: 'Looks up broker.local', fields: [['Type', 'A'], ['Name', 'broker.local']] },
      { no: 26, t: 2.12, from: '192.168.4.1', to: '192.168.4.11', protocol: 'DNS', info: `Answers ${BROKER}`, fields: [['Type', 'A'], ['Address', BROKER]] }
    ]
  }
]

export const CAPTURE_SECONDS = 12

export const EVIDENCE: WorkItem = {
  id: 'evidence-1',
  type: 'evidence',
  name: 'Node starts over after signing in',
  state: 'failed',
  origin: { tool: 'Packet analyzer', madeBy: 'you', at: '10:42' }
}

export const TASK: WorkItem = {
  id: 'task-214',
  type: 'task',
  name: 'Stop greenhouse node restarting',
  origin: { tool: 'Work board', madeBy: 'you', at: '10:42' }
}

export const CIRCUIT: WorkItem = {
  id: 'circuit-1',
  type: 'circuit',
  name: 'Greenhouse node, sheet 1',
  state: 'done',
  origin: { tool: 'Schematic editor', madeBy: 'you', at: '10:47' }
}
