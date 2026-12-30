import * as React from 'react'
import { Search } from 'lucide-react'
import { Hint } from '@components/ui/Hint'
import { Input } from '@components/ui/Input'
import { cn } from '@renderer/lib/utils'
import { complete, readFilter, type Suggestion } from '@shared/capture/filter'

/** The person may still be in the middle of a word. */
const PAUSE = 300
/** An expression is wrong most of the time while it is being typed. */
const LONG_PAUSE = 1500

function problemOf(text: string): string | null {
  try {
    readFilter(text)
    return null
  } catch (err) {
    return err instanceof Error ? err.message : String(err)
  }
}

export interface FilterBoxProps {
  value: string
  onChange: (text: string) => void
  /** Called once the text can be used as a filter. */
  onApply: (text: string) => void
}

/** Finds packets by simple words or an expression, and says what a field is called while the person types. */
export function FilterBox({ value, onChange, onApply }: FilterBoxProps): React.JSX.Element {
  const id = React.useId()
  const input = React.useRef<HTMLInputElement>(null)
  const caret = React.useRef<number | null>(null)
  const [cursor, setCursor] = React.useState<number | null>(null)
  const [marked, setMarked] = React.useState(-1)
  const [error, setError] = React.useState<string | null>(null)
  const { from, to, all } = cursor != null ? complete(value, cursor) : { from: 0, to: 0, all: [] }
  const isOpen = all.length > 0

  const apply = React.useCallback((): void => {
    const problem = problemOf(value)
    setError(problem)
    if (problem == null) onApply(value.trim())
  }, [value, onApply])
  React.useEffect(() => {
    const isFine = problemOf(value) == null
    if (isFine) setError(null)
    const timer = setTimeout(apply, isFine ? PAUSE : LONG_PAUSE)
    return () => clearTimeout(timer)
  }, [value, apply])

  // As soon as a suggestion is in the box: a letter typed before that would end up in the wrong place
  React.useLayoutEffect(() => {
    if (caret.current == null) return
    input.current?.focus()
    input.current?.setSelectionRange(caret.current, caret.current)
    caret.current = null
  })

  const put = ({ text }: Suggestion): void => {
    const next = `${value.slice(0, from)}${text} ${value.slice(to).trimStart()}`
    const at = from + text.length + 1
    onChange(next)
    setMarked(-1)
    setCursor(at)
    caret.current = at
  }
  const press = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      if (isOpen) e.stopPropagation()
      setCursor(null)
    } else if (e.key === 'Enter') {
      if (marked >= 0 && isOpen) put(all[marked])
      else {
        setCursor(null)
        apply()
      }
      e.preventDefault()
    } else if (isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setMarked((marked + (e.key === 'ArrowDown' ? 1 : marked < 0 ? all.length : all.length - 1)) % all.length)
      e.preventDefault()
    } else if (isOpen && marked >= 0 && e.key === 'Tab') {
      put(all[marked])
      e.preventDefault()
    }
  }

  return (
    <div className="shrink-0 border-b border-border px-5 py-2.5">
      <div className="flex items-start gap-2">
        <div className="relative flex-1">
          <Input
            ref={input}
            type="search"
            role="combobox"
            aria-label="Filter packets"
            aria-autocomplete="list"
            aria-expanded={isOpen}
            aria-controls={`${id}-list`}
            aria-activedescendant={isOpen && marked >= 0 ? `${id}-${marked}` : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder="Filter, for example dns or an address"
            leftIcon={<Search size={14} aria-hidden="true" />}
            value={value}
            error={error ?? undefined}
            onChange={(e) => {
              onChange(e.target.value)
              setCursor(e.target.selectionStart)
              setMarked(-1)
            }}
            onKeyDown={press}
            onBlur={() => setCursor(null)}
            onClear={() => onChange('')}
          />
          {isOpen && (
            <ul id={`${id}-list`} role="listbox" aria-label="Suggestions" className="absolute inset-x-0 top-full z-30 mt-1 rounded-md border border-border bg-bg p-1 text-sm shadow-md">
              {all.map((s, i) => (
                <li
                  key={s.text}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === marked}
                  // Before the box loses the focus
                  onMouseDown={(e) => {
                    e.preventDefault()
                    put(s)
                  }}
                  className={cn('flex cursor-pointer items-baseline gap-4 rounded-sm px-2 py-1 hover:bg-accent-subtle', i === marked && 'bg-accent-subtle')}
                >
                  <span className="font-mono text-xs">{s.text}</span>
                  <span className="min-w-0 flex-1 truncate text-right text-xs text-text-muted">{s.about}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <span className="flex h-9 items-center">
          <Hint label="filters">
            Simple words: an address (192.168.1.20), a network (10.0.0.0/8), a protocol (dns), a port (443) or any text. All of them have to fit, and -dns leaves packets out. For more, use the expressions of Wireshark, such as tcp.port == 443 and not http.
          </Hint>
        </span>
      </div>
    </div>
  )
}
