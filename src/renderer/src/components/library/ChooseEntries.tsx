import * as React from 'react'
import { Search } from 'lucide-react'
import { LIBRARY_KINDS, type ForeignEntries, type LibraryKindId, type NewEntry } from '@shared/library/kinds'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Input } from '@components/ui/Input'
import { StateLabel } from '@components/ui/StateLabel'
import { errorReason } from '@renderer/lib/error-reason'
import { entryView } from './entryViews'

export interface ChooseEntriesProps {
  kind: LibraryKindId
  found: ForeignEntries
  onAdd: (entries: NewEntry[]) => Promise<void>
  onClose: () => void
}

/** The library of another program can have hundreds of entries, so a person says which ones they want. */
export function ChooseEntries({ kind: kindId, found, onAdd, onClose }: ChooseEntriesProps): React.JSX.Element {
  const kind = LIBRARY_KINDS[kindId]
  const [search, setSearch] = React.useState('')
  const [chosen, setChosen] = React.useState<ReadonlySet<number>>(new Set(found.entries.length === 1 ? [0] : []))
  const [seen, setSeen] = React.useState(0)
  const [adding, setAdding] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const { Preview } = entryView(kindId)
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const texts = React.useMemo(() => found.entries.map(({ name, value }) => `${name} ${Object.values((value as { fields?: Record<string, string> }).fields ?? {}).join(' ')}`.toLowerCase()), [found])
  const shown = found.entries.flatMap((entry, i) => (words.every((word) => texts[i].includes(word)) ? [{ entry, i }] : []))
  const allShown = shown.length > 0 && shown.every(({ i }) => chosen.has(i))
  const choose = (which: number[], on: boolean): void => setChosen((now) => new Set(on ? [...now, ...which] : [...now].filter((i) => !which.includes(i))))

  async function add(): Promise<void> {
    setAdding(true)
    try {
      await onAdd([...chosen].sort((a, b) => a - b).map((i) => ({ kind: kindId, name: found.entries[i].name, value: found.entries[i].value })))
    } catch (err) {
      setError(errorReason(err, 'They could not be added.'))
      setAdding(false)
    }
  }

  const preview = found.entries[seen]
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        size="lg"
        title={`Add ${kind.plural} from ${found.file}`}
        footer={<Button loading={adding} disabled={chosen.size === 0 || adding} onClick={() => void add()}>Add {chosen.size === 0 ? kind.plural : `${chosen.size} ${chosen.size === 1 ? kind.name : kind.plural}`}</Button>}
      >
        <div className="grid h-96 grid-cols-2 gap-4">
          <div className="flex min-h-0 flex-col gap-2">
            <Input type="search" aria-label={`Search ${kind.plural}`} placeholder="Search" leftIcon={<Search size={14} />} value={search} onChange={(e) => setSearch(e.target.value)} onClear={() => setSearch('')} />
            <label className="flex items-center gap-2 border-b border-border pb-2 text-sm">
              <input type="checkbox" checked={allShown} disabled={shown.length === 0} onChange={(e) => choose(shown.map(({ i }) => i), e.target.checked)} />
              All {shown.length}
            </label>
            <ul className="min-h-0 flex-1 overflow-auto">
              {shown.map(({ entry, i }) => (
                <li key={i} className="[content-visibility:auto]">
                  <label className="flex items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-accent-subtle" onMouseEnter={() => setSeen(i)}>
                    <input type="checkbox" checked={chosen.has(i)} onFocus={() => setSeen(i)} onChange={(e) => choose([i], e.target.checked)} />
                    <span className="truncate">{entry.name}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex min-h-0 flex-col bg-floor">
            <div className="min-h-0 flex-1"><Preview name={preview.name} value={preview.value} /></div>
            <p className="line-clamp-2 px-3 pb-2 text-xs text-text-muted">{(preview.value as { fields?: Record<string, string> }).fields?.['Description'] ?? preview.name}</p>
            {preview.leftOut.length > 0 && <p className="px-3 pb-2 text-xs"><StateLabel state="needs-you">Not taken over: {[...new Set(preview.leftOut)].join(', ')}</StateLabel></p>}
          </div>
        </div>
        {error != null && <p role="alert" className="mt-2 text-sm text-error">{error}</p>}
      </DialogContent>
    </Dialog>
  )
}
