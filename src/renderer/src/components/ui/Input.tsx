import * as React from 'react'
import { X } from 'lucide-react'
import { cn } from '@renderer/lib/utils'

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string
  hint?: string
  error?: string
  leftIcon?: React.ReactNode
  rightIcon?: React.ReactNode
  onClear?: () => void
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, hint, error, leftIcon, rightIcon, onClear, id, ...props }, ref) => {
    const inputId = id ?? label?.toLowerCase().replace(/\s+/g, '-')
    const hasError = Boolean(error)
    const showClear = props.type === 'search' && onClear && props.value

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label
            htmlFor={inputId}
            className="text-sm font-medium"
            style={{ color: 'var(--color-text)' }}
          >
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          {leftIcon != null && (
            <span
              className="absolute left-3 flex items-center pointer-events-none"
              style={{ color: 'var(--color-text-muted)' }}
            >
              {leftIcon}
            </span>
          )}
          <input
            id={inputId}
            ref={ref}
            className={cn(
              'flex h-9 w-full rounded-md border px-3 py-2 text-sm transition-colors',
              'placeholder:text-text-muted',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-running focus-visible:ring-offset-1',
              'disabled:cursor-not-allowed disabled:opacity-50',
              hasError
                ? 'border-error focus-visible:ring-error'
                : 'border-border',
              leftIcon != null && 'pl-9',
              (rightIcon != null || Boolean(showClear)) && 'pr-9',
              className
            )}
            style={{
              backgroundColor: 'var(--color-bg-raised)',
              color: 'var(--color-text)'
            }}
            {...props}
          />
          {Boolean(showClear) ? (
            <button
              type="button"
              onClick={onClear}
              className="absolute right-3 flex items-center hover:opacity-70 transition-opacity"
              style={{ color: 'var(--color-text-muted)' }}
              aria-label="Clear"
            >
              <X size={14} />
            </button>
          ) : (
            rightIcon != null && (
              <span
                className="absolute right-3 flex items-center pointer-events-none"
                style={{ color: 'var(--color-text-muted)' }}
              >
                {rightIcon}
              </span>
            )
          )}
        </div>
        {error ? (
          <p className="text-xs" style={{ color: 'var(--color-error)' }}>
            {error}
          </p>
        ) : hint ? (
          <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
            {hint}
          </p>
        ) : null}
      </div>
    )
  }
)
Input.displayName = 'Input'

export { Input }
