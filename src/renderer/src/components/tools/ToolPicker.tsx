import * as React from 'react'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Input } from '@components/ui/Input'
import type { ToolInfo } from './toolInfo'

export interface ToolListProps {
  tools: readonly ToolInfo[]
  /** Shown first, under their own heading. */
  suggestedIds?: readonly string[]
  suggestedHeading?: string
  restHeading?: string
  onPick: (tool: ToolInfo) => void
}

export interface ToolPickerProps extends ToolListProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** For example "Add a tool" or "Send to". */
  title: string
}

/** Finds one tool among all of them, by its name, group or what it does. */
export function ToolPicker({ open, onOpenChange, title, onPick, ...list }: ToolPickerProps): React.JSX.Element {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title}>
        <ToolList
          {...list}
          onPick={(tool) => {
            onOpenChange(false)
            onPick(tool)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

/** The search and its results, for a dialog that has more to ask. */
export function ToolList({ tools, suggestedIds = [], suggestedHeading = 'Works well with this', restHeading, onPick }: ToolListProps): React.JSX.Element {
  const [query, setQuery] = React.useState('')
  const listRef = React.useRef<HTMLDivElement>(null)
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = tools.filter((t) => {
    const text = `${t.name} ${t.group ?? ''} ${t.summary ?? ''}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
  // Best match first: the name starts with it, the name has it, only the description has it
  const typed = query.trim().toLowerCase()
  const rank = (t: ToolInfo): number => {
    const name = t.name.toLowerCase()
    return name.startsWith(typed) ? 0 : words.every((w) => name.includes(w)) ? 1 : 2
  }
  const sorted = [...found].sort((a, b) => rank(a) - rank(b))
  const suggested = sorted.filter((t) => suggestedIds.includes(t.id))
  const rest = sorted.filter((t) => !suggestedIds.includes(t.id))

  // Enter picks the best match, and the top row when nothing is typed
  const shownFirst = words.length > 0 ? sorted[0] : (suggested[0] ?? rest[0])

  function move(e: React.KeyboardEvent): void {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const rows = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
    const at = rows.indexOf(document.activeElement as HTMLButtonElement)
    e.preventDefault()
    rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus()
  }

  const section = (heading: string, list: ToolInfo[]): React.JSX.Element | null =>
    list.length === 0 ? null : (
      <section aria-label={heading}>
        <h3 className="px-2 pb-1 pt-3 text-xs text-text-muted">{heading}</h3>
        <ul>
          {list.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => onPick(t)}
                className="flex w-full flex-col rounded-sm px-2 py-1.5 text-left -outline-offset-2 hover:bg-accent-subtle"
              >
                <span className="text-sm font-semibold">{t.name}</span>
                {t.summary != null && <span className="text-xs text-text-muted">{t.summary}</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>
    )

  return (
    <div onKeyDown={move}>
      <Input
        type="search"
        autoFocus
        aria-label="Search tools"
        placeholder={`Search ${tools.length} tools`}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onClear={() => setQuery('')}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && shownFirst != null) {
            e.preventDefault()
            onPick(shownFirst)
          }
        }}
      />
      <div ref={listRef} className="mt-1 h-80 overflow-auto">
        {section(suggestedHeading, suggested)}
        {section(restHeading ?? (suggested.length > 0 ? 'Every other tool' : 'Every tool'), rest)}
        {sorted.length === 0 && <p className="px-2 py-4 text-sm text-text-muted">No tool matches “{query}”.</p>}
      </div>
    </div>
  )
}
