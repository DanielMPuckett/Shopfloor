import * as React from 'react'
import { Circle, FolderOpen } from 'lucide-react'
import type { PacketLessonState } from '@components/tools/lessons/packets'
import { ResultBar } from '@components/tools/ResultBar'
import type { ToolScreenProps } from '@components/tools/screens'
import { SendItem, type ItemToMake } from '@components/tools/SendItem'
import { ToolFrame } from '@components/tools/ToolFrame'
import { Button } from '@components/ui/Button'
import { StateLabel } from '@components/ui/StateLabel'
import { errorReason } from '@renderer/lib/error-reason'
import { relativeTime } from '@renderer/lib/relative-time'
import type { ShownPacket } from '@shared/capture/read-packet'
import { isExpression } from '@shared/capture/filter'
import { duration, times } from '@shared/capture/troubles'
import type { CaptureEntry, CaptureSummary, CaptureView, RecordAsk, RecordSetup, TalkRow } from '@shared/captures'
import type { CaptureItem } from '@shared/item-types'
import type { PortItem } from '@shared/pipeline-types'
import { Conversation, TalkHead } from './Conversation'
import { FilterBox } from './FilterBox'
import { PacketDetails, type Part } from './PacketDetails'
import { PacketList, useRows } from './PacketList'
import { RawBytes } from './RawBytes'
import { RecordDialog } from './RecordDialog'
import { Timeline } from './Timeline'
import { VirtualRows } from './VirtualRows'

export const TOOL_ID = 'packet-analyzer'

export function fileSize(bytes: number): string {
  const [n, unit] = bytes < 1000 ? [bytes, 'bytes'] : bytes < 1e6 ? [bytes / 1e3, 'KB'] : bytes < 1e9 ? [bytes / 1e6, 'MB'] : [bytes / 1e9, 'GB']
  return `${Number(n.toPrecision(3)).toLocaleString('en-US')} ${unit}`
}

interface Reading {
  id: string
  name: string
  done: number
  /** Set while it is recorded from this card. */
  card?: string
  recordingSince?: number
}

function RecordingBar({ card, since, onStop }: { card: string; since?: number; onStop: () => void }): React.JSX.Element {
  const [now, setNow] = React.useState(Date.now)
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [])
  const seconds = since != null ? Math.max(0, Math.floor((now - since) / 1000)) : 0
  return (
    <ResultBar state={since == null ? 'needs-you' : 'running'} reason={since == null ? `Your system asks if ${card} may be recorded` : `Recording from ${card}, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}>
      <Button size="sm" variant="secondary" onClick={onStop}>{since == null ? 'Cancel' : 'Stop'}</Button>
    </ResultBar>
  )
}

/** The captures of a project, and the one that is open. */
export function PacketsScreen({ project, opened }: ToolScreenProps): React.JSX.Element {
  const { captures } = window.shopfloor
  const [entries, setEntries] = React.useState<CaptureEntry[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [reading, setReading] = React.useState<Reading | null>(null)
  const [setup, setSetup] = React.useState<RecordSetup | null>(null)
  const [open, setOpen] = React.useState<{ id: string; summary: CaptureSummary } | null>(null)
  const current = React.useRef<string | null>(null)
  const item = opened?.item
  const sent = item?.type === 'capture' ? (item.value as CaptureItem).file : undefined

  const list = React.useCallback(() => {
    captures.list(project.id).then(setEntries, (err: unknown) => {
      setEntries([])
      setError(errorReason(err, 'The captures of this project could not be listed.'))
    })
  }, [captures, project.id])
  React.useEffect(list, [list])
  React.useEffect(() => captures.onProgress(({ id, done, isRecording }) => setReading((now) => (now?.id !== id ? now : isRecording === true ? { ...now, recordingSince: Date.now() } : { id, name: now.name, done }))), [captures])
  React.useEffect(() => () => {
    if (current.current != null) void captures.close(current.current)
  }, [captures])

  const show = React.useCallback(async (name: string, start: (id: string) => Promise<CaptureSummary | null>, card?: string): Promise<void> => {
    const id = crypto.randomUUID()
    setError(null)
    setReading({ id, name, done: 0, ...(card != null ? { card } : {}) })
    try {
      const summary = await start(id)
      if (summary == null) return
      if (current.current != null) void captures.close(current.current)
      current.current = id
      setOpen({ id, summary })
    } catch (err) {
      setError(errorReason(err, 'This capture could not be opened.'))
    } finally {
      setReading((now) => (now?.id === id ? null : now))
    }
  }, [captures])
  const openFile = React.useCallback((file: CaptureEntry['file']) => show(file.path.split('/').at(-1) ?? file.path, (id) => captures.open(project.id, id, file)), [show, captures, project.id])
  React.useEffect(() => {
    if (sent != null) void openFile({ path: sent.path, ...(sent.in != null ? { in: sent.in } : {}) })
  }, [sent, openFile])

  // It is on both pages, the list and an open capture
  const onMake = (): Promise<void> => show('the sample', (id) => captures.sample(project.id, id)).then(list)
  const startRecording = (ask: RecordAsk): void => {
    setSetup(null)
    // Only this dialog, where the person said that they may, leads here
    void show('the recording', (id) => captures.record(project.id, id, { ...ask, mayRecord: true }), ask.card).then(list)
  }

  // A computer that was sent here is what to look for
  const host = item?.type === 'host' ? ((item.value as { address?: string }).address ?? '') : ''
  const workingOn = opened != null ? { id: opened.name, type: opened.item.type, name: opened.name } : undefined
  const isBusy = reading != null
  const actions = (
    <>
      <Button size="sm" variant="secondary" leftIcon={<Circle size={14} aria-hidden="true" />} disabled={isBusy} onClick={() => void captures.recordSetup().then(setSetup, (err: unknown) => setError(errorReason(err, 'The network cards could not be listed.')))}>Record</Button>
      <Button size="sm" variant={open != null ? 'secondary' : 'primary'} leftIcon={<FolderOpen size={14} aria-hidden="true" />} disabled={isBusy} onClick={() => void show('the capture', (id) => captures.pick(project.id, id))}>Open a capture</Button>
    </>
  )
  const waiting = reading?.card != null ? <RecordingBar card={reading.card} since={reading.recordingSince} onStop={() => void captures.stopRecording(reading.id)} /> : reading != null ? (
    <ResultBar state="running" reason={`Reading ${reading.name}${reading.done > 0 ? `, ${Math.floor(reading.done * 100)}%` : ''}`}>
      <Button size="sm" variant="ghost" onClick={() => void captures.close(reading.id)}>Stop</Button>
    </ResultBar>
  ) : undefined
  const notice = waiting ?? (error != null ? <ResultBar state="failed" reason={error} /> : undefined)

  const dialog = setup != null && <RecordDialog setup={setup} address={host} onStart={startRecording} onClose={() => setSetup(null)} />

  if (open != null) return <>{dialog}<OpenCapture key={open.id} project={project} capture={open} workingOn={workingOn} actions={actions} startFilter={host} notice={notice} onMake={onMake} onClose={() => {
    void captures.close(open.id)
    current.current = null
    setOpen(null)
  }} /></>
  return (
    <ToolFrame name="Packet analyzer" lesson={{ toolId: TOOL_ID, state: {} satisfies PacketLessonState, onMake }} workingOn={workingOn} actions={actions} result={notice}>
      {dialog}
      {entries == null ? null : entries.length === 0 ? (
        <p className="p-6 text-sm text-text-muted">No captures in this project yet</p>
      ) : (
        <ul aria-label="Captures" className="divide-y divide-border border-b border-border">
          {entries.map(({ file, name, bytes, at }) => (
            <li key={`${file.in} ${file.path}`}>
              <button type="button" disabled={reading != null} className="flex w-full items-baseline gap-4 px-5 py-3 text-left text-sm -outline-offset-2 enabled:hover:bg-accent-subtle" onClick={() => void openFile(file)}>
                <span className="font-semibold">{name}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-text-muted">{file.in === 'data' ? 'Kept by Shopfloor' : file.path}</span>
                <span className="text-xs tabular-nums text-text-muted">{fileSize(bytes)}</span>
                <span className="w-24 text-right text-xs text-text-muted">{relativeTime(Date.parse(at))}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </ToolFrame>
  )
}

/** The item is made once it is sent: a large capture takes a while. */
const sent = (type: string, name: string, make: () => Promise<PortItem>): ItemToMake => ({
  name,
  type,
  make: async () => ({ name, type, item: await make(), from: { tool: 'Packet analyzer', madeBy: 'you', at: new Date().toISOString() } })
})

interface OpenCaptureProps {
  project: ToolScreenProps['project']
  capture: { id: string; summary: CaptureSummary }
  workingOn?: React.ComponentProps<typeof ToolFrame>['workingOn']
  actions: React.ReactNode
  /** The filter to begin with. */
  startFilter: string
  /** Something about another capture, in place of the result of this one. */
  notice?: React.ReactNode
  /** Opens what the lesson is about. */
  onMake: () => Promise<void>
  onClose: () => void
}

function OpenCapture({ project, capture: { id, summary }, workingOn, actions, startFilter, notice, onMake, onClose }: OpenCaptureProps): React.JSX.Element {
  const { captures } = window.shopfloor
  const [talk, setTalk] = React.useState<TalkRow | null>(null)
  const [typed, setTyped] = React.useState(startFilter)
  const [filter, setFilter] = React.useState(startFilter)
  const [view, setView] = React.useState<CaptureView | null>(null)
  const [asked, setSelected] = React.useState(0)
  const [packet, setPacket] = React.useState<ShownPacket | null>(null)
  const [part, setPart] = React.useState<Part | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [reading, setReading] = React.useState(false)
  // A key can still be meant for a longer list, just before another one takes its place
  const selected = Math.max(0, Math.min(asked, (view?.count ?? 1) - 1))
  const { row, load } = useRows(id, view?.view ?? -1, view?.count ?? 0)
  const no = view != null ? row(selected)?.no : undefined

  /** A packet to select once the list that has it is there. */
  const wanted = React.useRef<number | null>(null)
  const showPacket = (next: number): void => {
    setReading(false)
    void (async () => {
      const at = view != null ? await captures.find(id, view.view, next).catch(() => null) : null
      if (at != null) return setSelected(at)
      // The filter leaves it out
      wanted.current = next
      setTyped('')
      setFilter('')
    })()
  }
  React.useEffect(() => {
    let isOld = false
    void (async () => {
      try {
        let next = await captures.view(id, { ...(talk != null ? { talk: talk.talk } : {}), ...(filter !== '' ? { filter } : {}) })
        if (isOld) return
        const at = wanted.current != null ? await captures.find(id, next.view, wanted.current) : null
        if (isOld) return
        wanted.current = null
        setSelected(at ?? 0)
        setView(next)
        while (next.done < 1) {
          next = await captures.more(id, next.view)
          if (isOld) return
          setView(next)
        }
      } catch (err) {
        if (!isOld) setError(errorReason(err, 'The packets could not be listed.'))
      }
    })()
    return () => {
      isOld = true
    }
  }, [captures, id, talk, filter])
  // A row can be selected without being on the page, such as with the End key
  React.useEffect(() => load(selected, 1), [load, selected])
  React.useEffect(() => {
    if (no == null) return
    let isOld = false
    captures.packet(id, no).then((next) => {
      if (isOld) return
      setPacket(next)
      setPart(null)
    }, (err: unknown) => !isOld && setError(errorReason(err, 'The packet could not be read.')))
    return () => {
      isOld = true
    }
  }, [captures, id, no])

  const what = summary.packets === 0 ? 'Empty' : `${times(summary.packets, 'packet')} in ${duration(summary.seconds)}`
  const found = [
    ...(summary.failed > 0 ? [`${times(summary.failed, 'conversation')} failed`] : []),
    ...(summary.repeats > 0 ? [`${times(summary.repeats, 'packet')} sent again`] : []),
    ...(summary.problem != null ? [summary.problem.replace(/\.$/, '')] : [])
  ]
  const state = summary.failed > 0 ? 'failed' : found.length > 0 ? 'needs-you' : 'done'
  const isEmpty = summary.packets === 0
  const lesson: PacketLessonState = {
    capture: summary.name,
    isReading: talk != null && reading,
    filter,
    ...(talk != null ? { talk: { a: talk.a, b: talk.b } } : {}),
    // Not one that is still shown from before
    ...(packet != null && packet.no === no ? { packet: { no: packet.no, info: packet.info } } : {})
  }

  return (
    <ToolFrame
      name="Packet analyzer"
      lesson={{ toolId: TOOL_ID, state: lesson, onMake }}
      workingOn={workingOn}
      actions={
        <>
          <Button size="sm" variant="ghost" onClick={onClose}>All captures</Button>
          {actions}
        </>
      }
      result={
        notice ?? (error != null ? <ResultBar state="failed" reason={error} /> : (
          <ResultBar state={state} reason={<><span className="font-semibold">{summary.name}</span>: {[what, ...found].join('. ')}.</>}>
            {!isEmpty && <SendItem projectId={project.id} currentToolId={TOOL_ID} variant="secondary" source={sent('capture', summary.name, () => captures.item(id))} />}
          </ResultBar>
        ))
      }
      sideLabel="Conversations"
      side={isEmpty ? undefined : <Talks id={id} count={summary.talks} selected={talk?.talk ?? null} onSelect={(next) => {
        setTalk(next)
        setReading(false)
      }} packets={summary.packets} />}
      detailsLabel="Packet details"
      details={packet != null && no != null ? <PacketDetails packet={packet} selected={part} onSelect={setPart} onFilter={(text) => setTyped(typed.trim() !== '' && isExpression(typed) ? `(${typed.trim()}) && ${text}` : text)} /> : undefined}
    >
      {isEmpty ? <p className="p-6 text-sm text-text-muted">There are no packets in this capture</p> : view != null && (
        <div className="flex h-full flex-col">
          {talk != null && (
            <TalkHead talk={talk} isReading={reading} onRead={setReading} onShow={showPacket}>
              <SendItem projectId={project.id} currentToolId={TOOL_ID} source={sent('evidence', `${talk.a} to ${talk.b}`, () => captures.evidence(id, talk.talk))} />
            </TalkHead>
          )}
          {talk != null && reading ? <Conversation id={id} talk={talk} onShow={showPacket} /> : <>
          <FilterBox value={typed} onChange={setTyped} onApply={setFilter} />
          <Timeline view={view} selected={packet ?? undefined} onSelect={(mark) => setSelected(mark.row)} />
          {view.done < 1 && <p role="status" className="border-b border-border px-5 py-1.5 text-xs text-text-muted">Looked at {Math.floor(view.done * 100)}% of the packets</p>}
          {view.count === 0 && view.done === 1 && <p className="flex-1 px-5 py-8 text-center text-sm text-text-muted">No packets fit “{filter}”</p>}
          {view.count > 0 && <PacketList key={view.view} count={view.count} selected={selected} onSelect={setSelected} row={row} onShow={load} />}
          {view.count > 0 && packet != null ? <RawBytes packet={packet} selected={part} onSelect={setPart} /> : <div className="h-52 shrink-0 border-t border-border bg-floor" />}
          </>}
        </div>
      )}
    </ToolFrame>
  )
}

const TALK_HEIGHT = 86
const TALKS_PART = 100

function Talks({ id, count, selected, onSelect, packets }: { id: string; count: number; selected: number | null; onSelect: (talk: TalkRow | null) => void; packets: number }): React.JSX.Element {
  const [parts, setParts] = React.useState<ReadonlyMap<number, TalkRow[]>>(new Map())
  const asked = React.useRef(new Set<number>())
  const load = React.useCallback((from: number, shown: number) => {
    for (let part = Math.floor(Math.max(0, from - 1) / TALKS_PART); part * TALKS_PART < Math.min(count, from + shown); part++) {
      if (asked.current.has(part)) continue
      asked.current.add(part)
      window.shopfloor.captures.talks(id, part * TALKS_PART, TALKS_PART).then(
        (rows) => setParts((now) => new Map(now).set(part, rows)),
        () => asked.current.delete(part)
      )
    }
  }, [id, count])
  const button = 'flex h-full w-full flex-col justify-center border-b border-border px-4 text-left -outline-offset-2 hover:bg-accent-subtle aria-[current]:bg-accent-subtle'
  return (
    <VirtualRows
      className="h-full"
      role="list"
      count={count + 1}
      height={TALK_HEIGHT}
      onShow={load}
      row={(i) => {
        const t = i > 0 ? parts.get(Math.floor((i - 1) / TALKS_PART))?.[(i - 1) % TALKS_PART] : undefined
        const worst = t?.troubles[0]
        return (
          <div key={i} role="listitem" style={{ height: TALK_HEIGHT }}>
            {i === 0 ? (
              <button type="button" className={button} aria-current={selected == null ? 'true' : undefined} onClick={() => onSelect(null)}>
                <span className="text-sm font-semibold">All packets</span>
                <span className="text-xs text-text-muted">{times(count, 'conversation')}, {times(packets, 'packet')}</span>
              </button>
            ) : t == null ? <div className="h-full border-b border-border" /> : (
              <button type="button" className={button} aria-current={selected === t.talk ? 'true' : undefined} onClick={() => onSelect(t)}>
                <span className="block w-full truncate text-sm font-semibold" title={t.a}>{t.a}</span>
                <span className="block w-full truncate text-sm" title={t.b}>to {t.b}</span>
                <span className="mt-0.5 flex w-full items-center justify-between gap-2 text-xs text-text-muted">
                  <span className="truncate">{t.protocol}, {times(t.packets, 'packet')}</span>
                  {worst != null && <StateLabel state={worst.isSerious ? 'failed' : 'needs-you'}>{worst.isSerious ? worst.text : t.troubles.length > 1 ? `${t.troubles.length} notes` : worst.text}</StateLabel>}
                </span>
              </button>
            )}
          </div>
        )
      }}
    />
  )
}
