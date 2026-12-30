import * as React from 'react'
import { StateLabel } from '@components/ui/StateLabel'
import { Button } from '@components/ui/Button'
import { errorReason } from '@renderer/lib/error-reason'
import { cn } from '@renderer/lib/utils'
import type { Followed, Said } from '@shared/capture/follow'
import { duration, times } from '@shared/capture/troubles'
import type { TalkRow } from '@shared/captures'

export interface TalkHeadProps {
  talk: TalkRow
  isReading: boolean
  onRead: (isReading: boolean) => void
  /** Leads to a packet, by its number. */
  onShow: (no: number) => void
  children?: React.ReactNode
}

/** Who talks in a conversation, and what went wrong in it. */
export function TalkHead({ talk, isReading, onRead, onShow, children }: TalkHeadProps): React.JSX.Element {
  return (
    <div className="shrink-0 border-b border-border">
      <div className="flex flex-wrap items-center gap-2 px-5 py-2">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{talk.a} to {talk.b}</h2>
        {[false, true].map((reads) => (
          <button key={String(reads)} type="button" aria-pressed={isReading === reads} onClick={() => onRead(reads)} className="h-8 rounded-md px-3 text-xs font-semibold text-text-muted hover:text-text aria-pressed:bg-accent-subtle aria-pressed:text-text">
            {reads ? 'What they said' : 'Packets'}
          </button>
        ))}
        {children}
      </div>
      {talk.troubles.length > 0 && (
        <ul aria-label="Problems" className="border-t border-border">
          {talk.troubles.map(({ id, isSerious, text, about, no }) => (
            <li key={id} className="flex items-baseline gap-3 px-5 py-1.5 text-sm">
              <StateLabel state={isSerious ? 'failed' : 'needs-you'} className="font-semibold">{text}</StateLabel>
              <span className="min-w-0 max-w-prose flex-1">{about}</span>
              {no != null && <Button size="sm" variant="link" className="h-auto p-0" onClick={() => onShow(no)}>Packet {no}</Button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Longer ones are shown in full only when the person asks. */
const SHORT = 6000

function Message({ said, name, onShow }: { said: Said; name: string; onShow: (no: number) => void }): React.JSX.Element {
  const [isWhole, setWhole] = React.useState(false)
  const all = said.text ?? hexOf(said.bytes)
  const isLong = all.length > SHORT
  return (
    <li className={cn('border-b border-border px-5 py-3', said.side === 1 && 'bg-bg-subtle')}>
      {said.missing != null && <p className="mb-2"><StateLabel state="needs-you">{times(said.missing, 'byte')} before this are not in the capture</StateLabel></p>}
      <p className="flex flex-wrap items-baseline gap-x-3 text-xs text-text-muted">
        <span className="font-semibold text-text">{name}</span>
        <span>{times(said.bytes.length, 'byte')}</span>
        {said.pause >= 0.0005 && <span>{duration(said.pause)} later</span>}
        <span className="flex-1" />
        <Button size="sm" variant="link" className="h-auto p-0" onClick={() => onShow(said.no)}>Packet {said.no}</Button>
      </p>
      <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs">{isWhole || !isLong ? all : `${all.slice(0, SHORT)}…`}</pre>
      {isLong && !isWhole && <Button size="sm" variant="ghost" className="mt-1" onClick={() => setWhole(true)}>Show all</Button>}
    </li>
  )
}

/** Sixteen bytes in each line, with the letters that they stand for. */
function hexOf(bytes: Uint8Array): string {
  const lines: string[] = []
  for (let at = 0; at < Math.min(bytes.length, 8192); at += 16) {
    const part = [...bytes.subarray(at, at + 16)]
    lines.push(`${part.map((b) => b.toString(16).padStart(2, '0')).join(' ').padEnd(49)}${part.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '·')).join('')}`)
  }
  return lines.join('\n') + (bytes.length > 8192 ? '\n…' : '')
}

/** Everything that was said in a conversation, from start to end. */
export function Conversation({ id, talk, onShow }: { id: string; talk: TalkRow; onShow: (no: number) => void }): React.JSX.Element {
  const [followed, setFollowed] = React.useState<Followed | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  React.useEffect(() => {
    let isOld = false
    setFollowed(null)
    window.shopfloor.captures.follow(id, talk.talk).then((next) => !isOld && setFollowed(next), (err: unknown) => !isOld && setError(errorReason(err, 'This conversation could not be read.')))
    return () => {
      isOld = true
    }
  }, [id, talk.talk])
  if (error != null) return <p className="px-5 py-3"><StateLabel state="failed">{error}</StateLabel></p>
  if (followed == null) return <></>
  const { said, isEncrypted, isCut, sent } = followed
  if (said.length === 0) return <p className="px-5 py-8 text-center text-sm text-text-muted">Nobody said anything in this conversation</p>
  return (
    <div className="relative min-h-0 flex-1 overflow-auto">
      <p className="border-b border-border px-5 py-1.5 text-xs text-text-muted">
        {talk.a} sent {times(sent[0], 'byte')}, and {talk.b} sent {times(sent[1], 'byte')}.{isEncrypted && ' It is encrypted, so only the two of them can read it.'}
      </p>
      <ol aria-label="Messages">
        {said.map((s) => <Message key={`${s.no} ${s.side}`} said={s} name={s.side === 0 ? talk.a : talk.b} onShow={onShow} />)}
      </ol>
      {isCut && <p className="px-5 py-3 text-sm text-text-muted">There is more, which is too long to show here</p>}
    </div>
  )
}
