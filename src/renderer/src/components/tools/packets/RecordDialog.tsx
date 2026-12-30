import * as React from 'react'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Hint } from '@components/ui/Hint'
import { Input } from '@components/ui/Input'
import { NativeSelect } from '@components/ui/NativeSelect'
import { MOST_SECONDS, type RecordAsk, type RecordSetup } from '@shared/captures'

const LENGTHS = [
  { seconds: MOST_SECONDS, label: 'Until I stop it, an hour at most' },
  { seconds: 10, label: '10 seconds' },
  { seconds: 60, label: '1 minute' },
  { seconds: 600, label: '10 minutes' }
]

/** What to record, and the person's word that they may. */
export function RecordDialog({ setup: { cards, missing, asksPassword }, address: startAddress, onStart, onClose }: {
  setup: RecordSetup
  address: string
  onStart: (ask: RecordAsk) => void
  onClose: () => void
}): React.JSX.Element {
  const [card, setCard] = React.useState(cards[0]?.id ?? '')
  const [seconds, setSeconds] = React.useState(MOST_SECONDS)
  const [address, setAddress] = React.useState(startAddress)
  const [mayRecord, setMayRecord] = React.useState(false)
  const id = React.useId()
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent
        size="sm"
        title="Record network traffic"
        footer={missing != null ? <Button onClick={onClose}>Close</Button> : (
          <>
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" form={id} disabled={!mayRecord}>Record</Button>
          </>
        )}
      >
        {missing != null ? <p role="alert" className="text-sm">{missing}</p> : (
          <form id={id} className="flex flex-col gap-4" onSubmit={(event) => {
            event.preventDefault()
            onStart({ card, seconds, ...(address.trim() !== '' ? { address: address.trim() } : {}) })
          }}>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-card`} className="text-sm font-medium">Network card</label>
              <NativeSelect id={`${id}-card`} value={card} onChange={(event) => setCard(event.target.value)}>
                {cards.map((c) => <option key={c.id} value={c.id}>{c.isInternal ? `${c.id}, inside this computer` : `${c.id}, ${c.address}`}</option>)}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-length`} className="text-sm font-medium">How long</label>
              <NativeSelect id={`${id}-length`} value={seconds} onChange={(event) => setSeconds(Number(event.target.value))}>
                {LENGTHS.map(({ seconds: value, label }) => <option key={value} value={value}>{label}</option>)}
              </NativeSelect>
            </div>
            <Input label="Only with this address" placeholder="All addresses" value={address} onChange={(event) => setAddress(event.target.value)} />
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1 accent-accent" checked={mayRecord} onChange={(event) => setMayRecord(event.target.checked)} />
              This is my network, or its owner allows me to record on it
            </label>
            {asksPassword && (
              <p className="flex items-center gap-1 text-sm text-text-muted">
                Your system asks for your permission next
                <Hint label="this permission">Only the program that records gets it, for this recording. Shopfloor itself never has it.</Hint>
              </p>
            )}
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
