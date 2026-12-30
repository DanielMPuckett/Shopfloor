import * as React from 'react'
import { X } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { IconButton } from '@components/ui/IconButton'
import { Input } from '@components/ui/Input'
import type { DoneWhen } from '@shared/ipc-types'

/** What must be true before a task is done, each to tick. */
export function DoneWhenList({ items, onChange }: { items: DoneWhen[]; onChange: (items: DoneWhen[]) => void }): React.JSX.Element {
  const [typed, setTyped] = React.useState('')
  const add = (): void => {
    if (typed.trim() !== '') onChange([...items, { text: typed.trim() }])
    setTyped('')
  }
  const change = (i: number, to: DoneWhen | null): void => onChange(items.flatMap((item, at) => (at !== i ? [item] : to != null ? [to] : [])))
  return (
    <fieldset>
      <legend className="text-sm font-medium">Done when</legend>
      <ul>
        {items.map((item, i) => (
          <li key={i} className="flex items-center gap-2">
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5 text-sm">
              <input type="checkbox" className="accent-accent" checked={item.done === true} onChange={(e) => change(i, { text: item.text, done: e.target.checked })} />
              <span className="min-w-0 [overflow-wrap:anywhere]">{item.text}</span>
            </label>
            <IconButton icon={X} label={`Remove ${item.text}`} onClick={() => change(i, null)} />
          </li>
        ))}
      </ul>
      <div className="mt-1.5 flex items-center gap-2">
        <div className="min-w-0 flex-1">
          {/* What is typed counts without a press on Add, too: people go straight to Save */}
          <Input aria-label="What must be true" placeholder="What must be true" value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={add} onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            add()
          }} />
        </div>
        <Button size="sm" variant="secondary" disabled={typed.trim() === ''} onClick={add}>Add</Button>
      </div>
    </fieldset>
  )
}
