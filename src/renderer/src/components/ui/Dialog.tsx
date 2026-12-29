import * as React from 'react'
import * as RadixDialog from '@radix-ui/react-dialog'
import type { DismissableLayerProps } from '@radix-ui/react-dismissable-layer'
import { X } from 'lucide-react'
import { cn } from '@renderer/lib/utils'

export interface DialogProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children?: React.ReactNode
}

function Dialog({ open, onOpenChange, children }: DialogProps): React.JSX.Element {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      {children}
    </RadixDialog.Root>
  )
}

function DialogTrigger({
  children,
  asChild
}: {
  children: React.ReactNode
  asChild?: boolean
}): React.JSX.Element {
  return <RadixDialog.Trigger asChild={asChild}>{children}</RadixDialog.Trigger>
}

const dialogSizeClasses = {
  sm: 'max-w-[400px]',
  md: 'max-w-[560px]',
  lg: 'max-w-[720px]',
  fullscreen: 'max-w-none w-screen h-screen rounded-none'
}

/** Notes what had the focus just before the dialog opened. Drawn inside it, so it runs before anything takes the focus. */
function RememberOpener({ opener }: { opener: React.MutableRefObject<Element | null> }): null {
  React.useState(() => {
    opener.current = document.activeElement
    return null
  })
  return null
}

export interface DialogContentProps extends React.HTMLAttributes<HTMLDivElement> {
  size?: 'sm' | 'md' | 'lg' | 'fullscreen'
  title: string
  description?: string
  footer?: React.ReactNode
  hideCloseButton?: boolean
  onEscapeKeyDown?: (e: KeyboardEvent) => void
  /** Overrides where the focus goes on closing. */
  onCloseAutoFocus?: (e: Event) => void
  onPointerDownOutside?: DismissableLayerProps['onPointerDownOutside']
}

function DialogContent({
  size = 'md',
  title,
  description,
  footer,
  hideCloseButton = false,
  className,
  children,
  onEscapeKeyDown,
  onPointerDownOutside,
  onCloseAutoFocus,
  ...props
}: DialogContentProps): React.JSX.Element {
  const opener = React.useRef<Element | null>(null)
  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
        style={{ backgroundColor: 'var(--color-scrim)' }}
      >
        <RadixDialog.Content
          className={cn(
            'relative z-50 w-full rounded-lg shadow-lg flex flex-col bg-bg',
            'focus:outline-none',
            size === 'fullscreen' ? 'h-screen' : 'max-h-[85vh]',
            dialogSizeClasses[size],
            className
          )}
          onEscapeKeyDown={onEscapeKeyDown}
          onPointerDownOutside={onPointerDownOutside}
          onCloseAutoFocus={(e) => {
            if (onCloseAutoFocus != null) return onCloseAutoFocus(e)
            // Most dialogs here open without a Radix trigger, which would leave the focus on the page body
            if (!(opener.current instanceof HTMLElement) || !opener.current.isConnected) return
            e.preventDefault()
            opener.current.focus()
          }}
          {...props}
        >
          <RememberOpener opener={opener} />
          {/* Header */}
          <div
            className="flex items-start justify-between gap-4 px-6 py-4 border-b shrink-0"
            style={{ borderColor: 'var(--color-border)' }}
          >
            <div className="min-w-0">
              <RadixDialog.Title
                className="text-base font-semibold"
                style={{ color: 'var(--color-text)' }}
              >
                {title}
              </RadixDialog.Title>
              {description && (
                <RadixDialog.Description
                  className="text-sm mt-1"
                  style={{ color: 'var(--color-text-muted)' }}
                >
                  {description}
                </RadixDialog.Description>
              )}
            </div>
            {!hideCloseButton && (
              <RadixDialog.Close
                className="rounded-md p-1 hover:bg-bg-subtle transition-colors focus-visible:outline-none focus-visible:ring-2 shrink-0"
                style={{ color: 'var(--color-text-muted)' }}
                aria-label="Close"
              >
                <X size={16} />
              </RadixDialog.Close>
            )}
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-6 py-4">{children}</div>

          {/* Footer */}
          {footer != null && (
            <div
              className="flex items-center justify-end gap-2 px-6 py-4 border-t shrink-0"
              style={{ borderColor: 'var(--color-border)' }}
            >
              {footer}
            </div>
          )}
        </RadixDialog.Content>
      </RadixDialog.Overlay>
    </RadixDialog.Portal>
  )
}

function DialogClose({
  children,
  asChild
}: {
  children: React.ReactNode
  asChild?: boolean
}): React.JSX.Element {
  return <RadixDialog.Close asChild={asChild}>{children}</RadixDialog.Close>
}

export { Dialog, DialogTrigger, DialogContent, DialogClose }
