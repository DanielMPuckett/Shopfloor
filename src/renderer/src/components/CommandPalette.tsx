import { shortPath } from '@renderer/lib/utils'
import * as React from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Search, FolderOpen } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import type { Project } from '@shared/ipc-types'

export interface CommandPaletteProps {
  projects: Project[]
  open: boolean
  loading?: boolean
  onClose: () => void
  onProjectSelect: (project: Project) => void
  /** Screens that can be opened by name, listed after the projects. */
  commands?: PaletteCommand[]
}

export interface PaletteCommand {
  id: string
  label: string
  run: () => void
}

function fuzzyMatch(query: string, text: string): boolean {
  if (!query) return true
  const q = query.toLowerCase()
  const t = text.toLowerCase()
  let qi = 0
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) qi++
  }
  return qi === q.length
}

export function CommandPalette({
  projects,
  open,
  loading = false,
  onClose,
  onProjectSelect,
  commands = []
}: CommandPaletteProps): React.JSX.Element {
  const [query, setQuery] = React.useState('')
  const [selectedIndex, setSelectedIndex] = React.useState(0)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const listRef = React.useRef<HTMLUListElement>(null)

  const filtered = React.useMemo(
    () => [
      ...projects
        .filter((p) => fuzzyMatch(query, p.name))
        .map((p) => ({ id: p.id, label: p.name, path: p.path, run: () => onProjectSelect(p) })),
      ...commands.filter((c) => fuzzyMatch(query, c.label)).map((c) => ({ ...c, path: null }))
    ],
    [projects, commands, query, onProjectSelect]
  )

  // Reset selection when filtered results change
  React.useEffect(() => {
    setSelectedIndex(0)
  }, [filtered.length, query])

  // Reset query when closed
  React.useEffect(() => {
    if (!open) {
      setQuery('')
      setSelectedIndex(0)
    }
  }, [open])

  // Focus input when opened
  React.useEffect(() => {
    if (open) {
      requestAnimationFrame(() => {
        inputRef.current?.focus()
      })
    }
  }, [open])

  function handleKeyDown(e: React.KeyboardEvent): void {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedIndex((i) => Math.min(i + 1, filtered.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedIndex((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const item = filtered[selectedIndex]
      if (item != null) handleSelect(item)
    }
  }

  function handleSelect(item: { run: () => void }): void {
    item.run()
    onClose()
  }

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-40"
          style={{ backgroundColor: 'var(--color-scrim)', backdropFilter: 'blur(2px)' }}
        />
        <Dialog.Content
          data-testid="command-palette"
          className="fixed left-1/2 top-1/3 z-50 w-full max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl shadow-2xl overflow-hidden"
          style={{
            backgroundColor: 'var(--color-bg)',
            border: '1px solid var(--color-border)'
          }}
          onKeyDown={handleKeyDown}
          aria-label="Command palette"
        >
          <Dialog.Title className="sr-only">Command Palette</Dialog.Title>

          {/* Search input */}
          <div
            className="flex items-center gap-3 px-4 py-3 border-b"
            style={{ borderColor: 'var(--color-border)' }}
          >
            <Search size={16} style={{ color: 'var(--color-text-muted)' }} className="shrink-0" />
            <input
              ref={inputRef}
              type="text"
              placeholder="Go to a project or screen"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="flex-1 bg-transparent text-sm outline-none placeholder:text-text-muted"
              style={{ color: 'var(--color-text)' }}
              aria-label="Search projects and screens"
              aria-autocomplete="list"
              aria-controls="command-palette-list"
              aria-activedescendant={
                (() => {
                  const active = filtered[selectedIndex]
                  return active != null ? `cp-item-${active.id}` : undefined
                })()
              }
            />
          </div>

          {/* Results */}
          <div className="max-h-72 overflow-y-auto py-1">
            {loading ? (
              <div
                className="flex items-center justify-center py-8 text-sm"
                style={{ color: 'var(--color-text-muted)' }}
              >
                Loading...
              </div>
            ) : filtered.length === 0 ? (
              <div
                className="flex items-center justify-center py-8 text-sm"
                style={{ color: 'var(--color-text-muted)' }}
              >
                {query ? `No results for "${query}"` : 'Nothing to open yet'}
              </div>
            ) : (
              <ul
                id="command-palette-list"
                ref={listRef}
                role="listbox"
                aria-label="Results"
                className="px-1"
              >
                {filtered.map((item, index) => (
                  <li
                    key={item.id}
                    id={`cp-item-${item.id}`}
                    role="option"
                    aria-selected={index === selectedIndex}
                  >
                    <button
                      className={cn(
                        'flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm text-left transition-colors',
                        'focus-visible:outline-none',
                        index === selectedIndex
                          ? 'bg-accent-subtle text-accent'
                          : 'text-text hover:bg-bg-subtle'
                      )}
                      onClick={() => handleSelect(item)}
                      onMouseEnter={() => setSelectedIndex(index)}
                    >
                      <FolderOpen
                        size={14}
                        className={cn(
                          'shrink-0',
                          index === selectedIndex
                            ? 'text-accent'
                            : 'text-text-muted'
                        )}
                      />
                      <span className="flex-1 truncate font-medium">{item.label}</span>
                      {item.path != null && (
                        <span className="shrink-0 text-xs font-mono truncate max-w-48 text-text-muted" title={item.path}>
                          {shortPath(item.path)}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Footer hint */}
          <div
            className="flex items-center gap-4 px-4 py-2 border-t text-xs"
            style={{
              borderColor: 'var(--color-border)',
              color: 'var(--color-text-muted)',
              backgroundColor: 'var(--color-bg-subtle)'
            }}
          >
            <span><kbd className="font-mono">↑↓</kbd> navigate</span>
            <span><kbd className="font-mono">↵</kbd> open</span>
            <span><kbd className="font-mono">Esc</kbd> close</span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
