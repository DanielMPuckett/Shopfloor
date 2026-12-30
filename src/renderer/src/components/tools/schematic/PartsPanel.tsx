import * as React from 'react'
import { Plus, Search } from 'lucide-react'
import { PLACE_LABEL } from '@components/library/EntryEditor'
import { PartThumb } from '@components/parts/PartSymbol'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import type { PartValue } from '@shared/item-types'
import { keep, type KeptEntry, type LibraryEntry } from '@shared/library/kinds'

export interface PartsPanelProps {
  entries: readonly LibraryEntry[]
  error: string | null
  /** The part that the next click places. */
  placing?: string
  onPlace: (entry: KeptEntry) => void
  onNew: () => void
  /** Opens the whole library, to copy, change, review and share parts. */
  onLibrary: () => void
}

/** What a person can put on a sheet: their own parts first. */
export function PartsPanel({ entries, error, placing, onPlace, onNew, onLibrary }: PartsPanelProps): React.JSX.Element {
  const [search, setSearch] = React.useState('')
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const found = entries.filter((entry) => {
    const { value, pins, fields } = entry.value as PartValue
    const text = [entry.name, value, ...pins.map((pin) => pin.name), ...Object.values(fields ?? {})].join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  })
  const drafts = entries.filter((entry) => entry.draft != null).length
  const usable = found.filter((entry) => entry.draft == null)
  return (
    <div className="flex flex-col gap-3 pb-3">
      <div className="sticky top-0 z-10 flex flex-col gap-2 bg-bg-subtle px-3 pb-1 pt-3">
        <Button size="sm" variant="secondary" leftIcon={<Plus size={14} aria-hidden="true" />} onClick={onNew}>New part</Button>
        <Input type="search" aria-label="Search parts" placeholder="Search" leftIcon={<Search size={14} />} value={search} onChange={(e) => setSearch(e.target.value)} onClear={() => setSearch('')} />
      </div>
      {error != null && <p role="alert" className="px-4 text-sm text-error">{error}</p>}
      {usable.length === 0 && error == null && entries.length > 0 && <p className="px-4 text-sm text-text-muted">Nothing found</p>}
      {(['project', 'user', 'built-in'] as const).map((place) => {
        const here = usable.filter((entry) => entry.place === place)
        if (here.length === 0) return null
        return (
          <section key={place} aria-label={PLACE_LABEL[place]}>
            <h2 className="px-4 py-1 text-xs font-medium text-text-muted">{PLACE_LABEL[place]}</h2>
            <ul>
              {here.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    aria-label={`Place ${entry.name}`}
                    aria-pressed={placing === entry.id}
                    className="flex w-full items-center gap-3 px-4 py-1 text-left -outline-offset-2 hover:bg-accent-subtle aria-pressed:bg-accent-subtle"
                    onClick={() => onPlace(keep(entry))}
                  >
                    <PartThumb value={entry.value as PartValue} />
                    <span className="min-w-0 text-sm">
                      <span className="block truncate">{entry.name}</span>
                      <span className="block truncate text-xs text-text-muted">{(entry.value as PartValue).value}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      <div className="px-3">
        <Button size="sm" variant="ghost" className="w-full" onClick={onLibrary}>{drafts > 0 ? `Parts library, ${drafts} to review` : 'Parts library'}</Button>
      </div>
    </div>
  )
}
