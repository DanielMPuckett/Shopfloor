import * as React from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@renderer/lib/utils'

/** A button in a toolbar that is only an icon. Its name is read out, and shown under the mouse. */
export function IconButton({ icon: Icon, label, className, ...props }: { icon: LucideIcon; label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>): React.JSX.Element {
  return (
    <button type="button" aria-label={label} title={label} className={cn('grid size-8 place-items-center rounded-md text-text-muted hover:bg-accent-subtle hover:text-text disabled:pointer-events-none disabled:opacity-50 aria-pressed:bg-accent-subtle aria-pressed:text-text', className)} {...props}>
      <Icon size={16} aria-hidden="true" />
    </button>
  )
}
