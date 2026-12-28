import * as React from 'react'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { StateLabel } from '@components/ui/StateLabel'
import type { WorkItem } from '@components/items/ItemChip'
import { ResultBar } from '@components/tools/ResultBar'
import { SendToMenu } from '@components/tools/SendToMenu'
import { ToolFrame } from '@components/tools/ToolFrame'
import type { ToolInfo } from '@components/tools/toolInfo'
import { CAPTURE_SECONDS, CONVERSATIONS, EVIDENCE, START_UPS, TOOLS, type Packet } from './data'

export interface PacketAnalyzerProps {
  /** The task this tool was sent, if any. */
  workingOn?: WorkItem
  onOpenWorkingOn?: () => void
  /** Set once the finding has been handed to another tool. */
  sentTo?: string
  onSend: (item: WorkItem, tool: ToolInfo) => void
  onOpenSentTo?: () => void
  /** No capture opened yet. */
  empty?: boolean
}

const LANES: Array<Packet['protocol']> = ['DHCP', 'TCP', 'MQTT']

function Timeline({ packets, selected, onSelect }: { packets: Packet[]; selected: number; onSelect: (no: number) => void }): React.JSX.Element {
  const x = (t: number): number => 70 + (t / CAPTURE_SECONDS) * 700
  return (
    <figure className="border-b border-border bg-floor px-5 py-4">
      <figcaption className="mb-2 text-xs text-text-muted">
        Every packet over {CAPTURE_SECONDS} seconds. The node signs in, goes quiet, then starts from the beginning.
      </figcaption>
      <svg viewBox="0 0 780 132" className="w-full min-w-3xl" role="group" aria-label="Packets over time">
        {START_UPS.map((t, i) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={4} y2={112} stroke="var(--color-failed)" strokeDasharray="3 5" opacity={i === 0 ? 0 : 1} />
            <text x={x(t) + 5} y={13} className="text-2xs" fill={i === 0 ? 'var(--color-text-muted)' : 'var(--color-error)'}>
              {i === 0 ? 'Start' : `Starts over (${i})`}
            </text>
          </g>
        ))}
        {LANES.map((lane, row) => (
          <g key={lane}>
            <text x={0} y={40 + row * 30} className="text-2xs" fill="var(--color-text-muted)">{lane}</text>
            <line x1={70} x2={770} y1={36 + row * 30} y2={36 + row * 30} stroke="var(--color-border)" />
            {packets.filter((p) => p.protocol === lane).map((p) => (
              <circle
                key={p.no}
                cx={x(p.t)}
                cy={36 + row * 30}
                r={p.no === selected ? 7 : 4.5}
                fill={p.no === selected ? 'var(--color-text)' : 'var(--color-text-muted)'}
                className="cursor-pointer"
                onClick={() => onSelect(p.no)}
              />
            ))}
          </g>
        ))}
        {[0, 3, 6, 9, 12].map((t) => (
          <text key={t} x={x(t)} y={128} className="text-2xs" textAnchor="middle" fill="var(--color-text-faint)">{t} s</text>
        ))}
      </svg>
    </figure>
  )
}

export function PacketAnalyzer({ workingOn, onOpenWorkingOn, sentTo, onSend, onOpenSentTo, empty = false }: PacketAnalyzerProps): React.JSX.Element {
  const [conversationId, setConversationId] = React.useState('node')
  const [filter, setFilter] = React.useState('')
  const [selectedNo, setSelectedNo] = React.useState(6)

  if (empty) {
    return (
      <ToolFrame name="Packet analyzer">
        <div className="flex h-full flex-col items-center justify-center gap-3">
          <p className="text-lg font-semibold">Open a saved capture, or record a new one</p>
          <p className="max-w-md text-center text-text-muted">Record only on a network you are allowed to monitor.</p>
          <div className="mt-2 flex gap-2">
            <Button>Open a capture</Button>
            <Button variant="secondary">Record</Button>
          </div>
        </div>
      </ToolFrame>
    )
  }

  const conversation = CONVERSATIONS.find((c) => c.id === conversationId) ?? CONVERSATIONS[0]
  const words = filter.trim().toLowerCase()
  const packets = conversation.packets.filter(
    (p) => words === '' || `${p.protocol} ${p.info} ${p.from} ${p.to}`.toLowerCase().includes(words)
  )
  const selected = conversation.packets.find((p) => p.no === selectedNo) ?? conversation.packets[0]

  return (
    <ToolFrame
      name="Packet analyzer"
      workingOn={workingOn}
      onOpenWorkingOn={onOpenWorkingOn}
      history={[
        { at: '10:42', text: 'Found 1 conversation with a problem' },
        { at: '10:41', text: 'Opened greenhouse.pcapng, 26 packets' }
      ]}
      result={
        <ResultBar
          state="failed"
          reason="greenhouse-node started over 3 times in 12 seconds, each time after signing in."
        >
          {sentTo != null && <Button variant="link" size="sm" onClick={onOpenSentTo}>Sent to {sentTo}</Button>}
          <SendToMenu item={EVIDENCE} tools={TOOLS} currentToolId="packets" onSend={onSend} variant={sentTo == null ? 'primary' : 'secondary'} />
        </ResultBar>
      }
      sideLabel="Conversations"
      side={
        <ul>
          {CONVERSATIONS.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                aria-current={c.id === conversation.id ? 'true' : undefined}
                onClick={() => { setConversationId(c.id); setSelectedNo(c.packets[0].no) }}
                className="block w-full border-b border-border px-4 py-3 text-left -outline-offset-2 hover:bg-accent-subtle aria-[current]:bg-accent-subtle"
              >
                <span className="block text-sm font-semibold">{c.name}</span>
                <span className="mt-0.5 flex items-center justify-between gap-2 text-xs text-text-muted">
                  {c.about}
                  {c.failed && <StateLabel state="failed" />}
                </span>
              </button>
            </li>
          ))}
        </ul>
      }
      detailsLabel="Packet details"
      details={
        <div className="p-4">
          <h2 className="text-lg font-semibold">Packet {selected.no}</h2>
          <p className="mt-0.5 text-sm">{selected.info}</p>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            {[['Time', `${selected.t.toFixed(2)} s`], ['From', selected.from], ['To', selected.to], ['Protocol', selected.protocol], ...selected.fields].map(([k, v]) => (
              <React.Fragment key={k}>
                <dt className="text-text-muted">{k}</dt>
                <dd className="break-words">{v}</dd>
              </React.Fragment>
            ))}
          </dl>
        </div>
      }
    >
      {conversation.id === 'node' && <Timeline packets={packets} selected={selected.no} onSelect={setSelectedNo} />}
      <div className="border-b border-border px-5 py-2.5">
        <Input
          type="search"
          aria-label="Filter packets"
          placeholder="Filter, for example MQTT or an address"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onClear={() => setFilter('')}
        />
      </div>
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-text-muted">
          <tr className="border-b border-border">
            {['No.', 'Time', 'From', 'To', 'Protocol', 'What it does'].map((h) => (
              <th key={h} scope="col" className="px-3 py-2 font-medium first:pl-5">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {packets.map((p) => (
            <tr
              key={p.no}
              aria-current={p.no === selected.no ? 'true' : undefined}
              onClick={() => setSelectedNo(p.no)}
              className="cursor-pointer border-b border-border/50 tabular-nums hover:bg-accent-subtle aria-[current]:bg-accent-subtle"
            >
              <td className="py-1.5 pl-5 pr-3">
                <button type="button" aria-label={`Show packet ${p.no}`} onClick={() => setSelectedNo(p.no)}>{p.no}</button>
              </td>
              <td className="px-3 py-1.5">{p.t.toFixed(2)}</td>
              <td className="px-3 py-1.5">{p.from}</td>
              <td className="px-3 py-1.5">{p.to}</td>
              <td className="px-3 py-1.5">{p.protocol}</td>
              <td className="px-3 py-1.5">{p.info}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {packets.length === 0 && <p className="px-5 py-8 text-center text-text-muted">No packets match “{filter}”.</p>}
    </ToolFrame>
  )
}
