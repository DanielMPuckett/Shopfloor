import * as React from 'react'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Input } from '@components/ui/Input'
import { Select } from '@components/ui/Select'
import { Textarea } from '@components/ui/Textarea'
import type { CircuitDesign, NetLabel, SheetUse } from '@shared/circuit/design'
import { sheetsToShow } from '@shared/circuit/edit-blocks'
import { reachOptions, signalOptions } from './Details'
import type { Mode } from './SheetCanvas'

export interface AddDialogProps {
  what: 'label' | 'block' | 'note'
  design: CircuitDesign
  use: SheetUse
  /** What the next click places. */
  onAdd: (mode: Mode) => void
  onClose: () => void
}

const TITLE = { label: 'New label', block: 'New block', note: 'New text' } as const
const NEW = '-'

/** Asks what a new label, block or text says, before it gets its place. */
export function AddDialog({ what, design, use, onAdd, onClose }: AddDialogProps): React.JSX.Element {
  const [name, setName] = React.useState('')
  const [reach, setReach] = React.useState<NetLabel['reach']>(use.path === '' ? 'sheet' : 'block')
  const [signal, setSignal] = React.useState('none')
  const [sheet, setSheet] = React.useState(NEW)
  const list = React.useId()
  const known = [...new Set(Object.values(design.sheets).flatMap((s) => s.labels.map((l) => l.name)))].sort()
  const others = sheetsToShow(design, use.sheet)

  function add(e: React.FormEvent): void {
    e.preventDefault()
    const text = name.trim()
    if (text === '') return
    if (what === 'note') onAdd({ kind: 'note', text: name })
    else if (what === 'block') onAdd({ kind: 'block', name: text, ...(sheet !== NEW ? { sheet } : {}) })
    else onAdd({ kind: 'label', label: { name: text, reach, ...(reach !== 'sheet' && signal !== 'none' ? { signal: signal as NetLabel['signal'] } : {}) } })
  }
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="sm" title={TITLE[what]}>
        <form className="flex flex-col gap-4" onSubmit={add}>
          {what === 'note' ? (
            <Textarea label="Text" rows={4} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          ) : (
            <Input label="Name" autoFocus list={what === 'label' ? list : undefined} value={name} onChange={(e) => setName(e.target.value)} />
          )}
          {what === 'label' && (
            <>
              <datalist id={list}>{known.map((label) => <option key={label} value={label} />)}</datalist>
              <Select label="Connects to" value={reach} options={reachOptions(use)} onValueChange={(next) => setReach(next as NetLabel['reach'])} />
              {reach !== 'sheet' && <Select label="Signal" value={signal} options={signalOptions} onValueChange={setSignal} />}
            </>
          )}
          {what === 'block' && others.length > 0 && (
            <Select label="Sheet" value={sheet} options={[{ value: NEW, label: 'A new sheet' }, ...others.map((id) => ({ value: id, label: design.sheets[id].name }))]} onValueChange={setSheet} />
          )}
          <Button type="submit" className="self-end" disabled={name.trim() === ''}>Choose its place</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
