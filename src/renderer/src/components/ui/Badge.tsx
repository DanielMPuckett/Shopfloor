import * as React from 'react'
import { X } from 'lucide-react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@renderer/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full font-medium transition-colors',
  {
    variants: {
      variant: {
        default: 'bg-bg-subtle text-text border border-border',
        success: 'bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-400',
        warning: 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-400',
        error: 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-400',
        info: 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-400',
        outline: 'border border-border text-text'
      },
      size: {
        sm: 'px-2 py-0.5 text-xs',
        md: 'px-2.5 py-0.5 text-sm'
      }
    },
    defaultVariants: {
      variant: 'default',
      size: 'md'
    }
  }
)

const dotColors: Record<string, string> = {
  default: 'var(--color-text-muted)',
  success: 'var(--color-success)',
  warning: 'var(--color-warning)',
  error: 'var(--color-error)',
  info: 'var(--color-info)',
  outline: 'var(--color-text-muted)'
}

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {
  dot?: boolean
  onRemove?: () => void
}

function Badge({
  className,
  variant = 'default',
  size,
  dot,
  onRemove,
  children,
  ...props
}: BadgeProps): React.JSX.Element {
  const dotColor = dotColors[variant ?? 'default']

  return (
    <span className={cn(badgeVariants({ variant, size, className }))} {...props}>
      {dot && (
        <span
          className="inline-block rounded-full shrink-0"
          style={{
            width: size === 'sm' ? '6px' : '8px',
            height: size === 'sm' ? '6px' : '8px',
            backgroundColor: dotColor
          }}
          aria-hidden="true"
        />
      )}
      {children}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="inline-flex items-center justify-center rounded-full hover:opacity-70 transition-opacity focus-visible:outline-none focus-visible:ring-1"
          style={{ width: size === 'sm' ? '12px' : '14px', height: size === 'sm' ? '12px' : '14px' }}
          aria-label="Remove"
        >
          <X size={size === 'sm' ? 8 : 10} />
        </button>
      )}
    </span>
  )
}

export { Badge, badgeVariants }
