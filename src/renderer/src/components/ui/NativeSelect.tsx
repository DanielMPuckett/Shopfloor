import * as React from 'react'
import { cn } from '@renderer/lib/utils'

/** The platform's own select, dressed like the other fields. Use `Select` where the options need more than text. */
export const NativeSelect = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => (
    <select
      ref={ref}
      className={cn(
        'h-9 rounded-md border border-border bg-bg-raised px-2 text-sm text-text',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-running focus-visible:ring-offset-1',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
)
NativeSelect.displayName = 'NativeSelect'
