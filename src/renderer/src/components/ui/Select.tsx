import * as React from 'react'
import * as RadixSelect from '@radix-ui/react-select'
import { Check, ChevronDown, ChevronUp, Loader2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export interface SelectGroup {
  label: string
  options: SelectOption[]
}

export interface SelectProps {
  value?: string
  onValueChange?: (value: string) => void
  placeholder?: string
  disabled?: boolean
  loading?: boolean
  options?: SelectOption[]
  groups?: SelectGroup[]
  label?: string
  error?: string
  hint?: string
  /** Names the control when there is no visible label. */
  ariaLabel?: string
  className?: string
}

function Select({
  value,
  onValueChange,
  placeholder = 'Select…',
  disabled,
  loading,
  options,
  groups,
  label,
  error,
  hint,
  ariaLabel,
  className
}: SelectProps): React.JSX.Element {
  const id = label?.toLowerCase().replace(/\s+/g, '-')

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && (
        <label
          htmlFor={id}
          className="text-sm font-medium"
          style={{ color: 'var(--color-text)' }}
        >
          {label}
        </label>
      )}
      <RadixSelect.Root value={value} onValueChange={onValueChange} disabled={disabled ?? loading}>
        <RadixSelect.Trigger
          id={id}
          aria-label={ariaLabel}
          className={cn(
            'flex h-9 w-full items-center justify-between rounded-md border px-3 py-2 text-sm',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-running focus-visible:ring-offset-1',
            'disabled:cursor-not-allowed disabled:opacity-50',
            error
              ? 'border-error'
              : 'border-border'
          )}
          style={{ backgroundColor: 'var(--color-bg-raised)', color: 'var(--color-text)' }}
        >
          <RadixSelect.Value placeholder={placeholder} />
          <RadixSelect.Icon>
            {loading ? (
              <Loader2 size={14} className="animate-spin" style={{ color: 'var(--color-text-muted)' }} />
            ) : (
              <ChevronDown size={14} style={{ color: 'var(--color-text-muted)' }} />
            )}
          </RadixSelect.Icon>
        </RadixSelect.Trigger>

        <RadixSelect.Portal>
          <RadixSelect.Content
            className="z-50 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-md border shadow-md"
            style={{
              backgroundColor: 'var(--color-bg-raised)',
              borderColor: 'var(--color-border)',
              boxShadow: 'var(--shadow-md)'
            }}
            position="popper"
            sideOffset={4}
          >
            <RadixSelect.ScrollUpButton className="flex justify-center py-1">
              <ChevronUp size={14} style={{ color: 'var(--color-text-muted)' }} />
            </RadixSelect.ScrollUpButton>

            <RadixSelect.Viewport className="p-1">
              {options?.map((opt) => (
                <SelectItem key={opt.value} value={opt.value} disabled={opt.disabled}>
                  {opt.label}
                </SelectItem>
              ))}
              {groups?.map((group) => (
                <RadixSelect.Group key={group.label}>
                  <RadixSelect.Label
                    className="px-2 py-1.5 text-xs font-semibold"
                    style={{ color: 'var(--color-text-muted)' }}
                  >
                    {group.label}
                  </RadixSelect.Label>
                  {group.options.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value} disabled={opt.disabled}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </RadixSelect.Group>
              ))}
            </RadixSelect.Viewport>

            <RadixSelect.ScrollDownButton className="flex justify-center py-1">
              <ChevronDown size={14} style={{ color: 'var(--color-text-muted)' }} />
            </RadixSelect.ScrollDownButton>
          </RadixSelect.Content>
        </RadixSelect.Portal>
      </RadixSelect.Root>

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

function SelectItem({
  value,
  disabled,
  children
}: {
  value: string
  disabled?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <RadixSelect.Item
      value={value}
      disabled={disabled}
      className={cn(
        'relative flex cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none',
        'focus:bg-accent-subtle',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-50'
      )}
      style={{ color: 'var(--color-text)' }}
    >
      <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
        <RadixSelect.ItemIndicator>
          <Check size={12} />
        </RadixSelect.ItemIndicator>
      </span>
      <RadixSelect.ItemText>{children}</RadixSelect.ItemText>
    </RadixSelect.Item>
  )
}

export { Select, SelectItem }
