import * as React from 'react'
import * as Tooltip from '@radix-ui/react-tooltip'

/**
 * A question mark that explains one term when hovered or focused. This is the only place
 * for text that explains the interface: see docs/DESIGN.md.
 */
export function Hint({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  const [open, setOpen] = React.useState(false)
  return (
    <Tooltip.Provider delayDuration={150}>
      <Tooltip.Root open={open} onOpenChange={setOpen}>
        <Tooltip.Trigger
          type="button"
          aria-label={`About ${label}`}
          // Radix closes on a press. Someone who clicks the mark wants to read it.
          onClick={(e) => {
            e.preventDefault()
            setOpen(true)
          }}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full align-middle text-xs text-text-muted hover:text-text"
        >
          <span aria-hidden="true" className="inline-flex size-4 items-center justify-center rounded-full border border-current leading-none">
            ?
          </span>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            sideOffset={4}
            collisionPadding={8}
            className="z-50 max-w-72 rounded-md border border-border bg-bg-raised px-3 py-2 text-xs font-normal text-text shadow-md"
          >
            {children}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  )
}
