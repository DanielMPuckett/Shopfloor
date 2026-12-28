import * as React from 'react'
import { cn } from '@renderer/lib/utils'

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string
  hint?: string
  error?: string
  maxLength?: number
  autoResize?: boolean
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    { className, label, hint, error, maxLength, autoResize = false, id, onChange, value, ...props },
    ref
  ) => {
    const textareaId = id ?? label?.toLowerCase().replace(/\s+/g, '-')
    const hasError = Boolean(error)
    const charCount = typeof value === 'string' ? value.length : 0

    const handleChange = React.useCallback(
      (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        if (autoResize && e.target instanceof HTMLTextAreaElement) {
          e.target.style.height = 'auto'
          e.target.style.height = `${e.target.scrollHeight}px`
        }
        onChange?.(e)
      },
      [autoResize, onChange]
    )

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label
            htmlFor={textareaId}
            className="text-sm font-medium"
            style={{ color: 'var(--color-text)' }}
          >
            {label}
          </label>
        )}
        <textarea
          id={textareaId}
          ref={ref}
          value={value}
          onChange={handleChange}
          maxLength={maxLength}
          className={cn(
            'flex min-h-[80px] w-full rounded-md border px-3 py-2 text-sm transition-colors',
            'placeholder:text-text-muted',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-running focus-visible:ring-offset-1',
            'disabled:cursor-not-allowed disabled:opacity-50',
            autoResize ? 'resize-none overflow-hidden' : 'resize-none',
            hasError
              ? 'border-error focus-visible:ring-error'
              : 'border-border',
            className
          )}
          style={{
            backgroundColor: 'var(--color-bg)',
            color: 'var(--color-text)',
            maxHeight: autoResize ? '50vh' : undefined
          }}
          {...props}
        />
        <div className="flex items-start justify-between gap-2">
          <div>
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
          {maxLength !== undefined && (
            <p
              className="text-xs shrink-0 ml-auto"
              style={{
                color:
                  charCount >= maxLength ? 'var(--color-error)' : 'var(--color-text-muted)'
              }}
            >
              {charCount}/{maxLength}
            </p>
          )}
        </div>
      </div>
    )
  }
)
Textarea.displayName = 'Textarea'

export { Textarea }
