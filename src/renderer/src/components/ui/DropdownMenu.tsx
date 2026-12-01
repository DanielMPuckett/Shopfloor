import * as React from 'react'
import * as RadixDropdown from '@radix-ui/react-dropdown-menu'
import { Check, ChevronRight } from 'lucide-react'
import { cn } from '@renderer/lib/utils'

function DropdownMenu({
  children,
  ...props
}: RadixDropdown.DropdownMenuProps): React.JSX.Element {
  return <RadixDropdown.Root {...props}>{children}</RadixDropdown.Root>
}

function DropdownMenuTrigger({
  children,
  asChild
}: {
  children: React.ReactNode
  asChild?: boolean
}): React.JSX.Element {
  return <RadixDropdown.Trigger asChild={asChild}>{children}</RadixDropdown.Trigger>
}

export interface DropdownMenuContentProps extends RadixDropdown.DropdownMenuContentProps {
  className?: string
}

function DropdownMenuContent({
  className,
  sideOffset = 4,
  ...props
}: DropdownMenuContentProps): React.JSX.Element {
  return (
    <RadixDropdown.Portal>
      <RadixDropdown.Content
        sideOffset={sideOffset}
        className={cn(
          'z-50 min-w-[160px] overflow-hidden rounded-md border p-1 shadow-md',
          'animate-in fade-in-0 zoom-in-95',
          className
        )}
        style={{
          backgroundColor: 'var(--color-bg)',
          borderColor: 'var(--color-border)',
          boxShadow: 'var(--shadow-md)'
        }}
        {...props}
      />
    </RadixDropdown.Portal>
  )
}

export interface DropdownMenuItemProps extends RadixDropdown.DropdownMenuItemProps {
  icon?: React.ReactNode
  shortcut?: string
  destructive?: boolean
}

function DropdownMenuItem({
  className,
  icon,
  shortcut,
  destructive,
  children,
  ...props
}: DropdownMenuItemProps): React.JSX.Element {
  return (
    <RadixDropdown.Item
      className={cn(
        'relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none',
        'focus:bg-bg-subtle',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
        destructive && 'focus:bg-red-50 dark:focus:bg-red-950',
        className
      )}
      style={{
        color: destructive ? 'var(--color-error)' : 'var(--color-text)'
      }}
      {...props}
    >
      {icon != null && (
        <span className="shrink-0" style={{ color: destructive ? 'var(--color-error)' : 'var(--color-text-muted)' }}>
          {icon}
        </span>
      )}
      <span className="flex-1">{children}</span>
      {shortcut && (
        <span
          className="text-xs ml-auto pl-4 tracking-widest"
          style={{ color: 'var(--color-text-muted)' }}
        >
          {shortcut}
        </span>
      )}
    </RadixDropdown.Item>
  )
}

function DropdownMenuSeparator({ className }: { className?: string }): React.JSX.Element {
  return (
    <RadixDropdown.Separator
      className={cn('my-1 h-px', className)}
      style={{ backgroundColor: 'var(--color-border)' }}
    />
  )
}

function DropdownMenuLabel({
  className,
  children,
  ...props
}: RadixDropdown.DropdownMenuLabelProps): React.JSX.Element {
  return (
    <RadixDropdown.Label
      className={cn('px-2 py-1.5 text-xs font-semibold', className)}
      style={{ color: 'var(--color-text-muted)' }}
      {...props}
    >
      {children}
    </RadixDropdown.Label>
  )
}

function DropdownMenuCheckboxItem({
  className,
  children,
  checked,
  ...props
}: RadixDropdown.DropdownMenuCheckboxItemProps): React.JSX.Element {
  return (
    <RadixDropdown.CheckboxItem
      className={cn(
        'relative flex cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none',
        'focus:bg-bg-subtle',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
        className
      )}
      style={{ color: 'var(--color-text)' }}
      checked={checked}
      {...props}
    >
      <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
        <RadixDropdown.ItemIndicator>
          <Check size={12} />
        </RadixDropdown.ItemIndicator>
      </span>
      {children}
    </RadixDropdown.CheckboxItem>
  )
}

function DropdownMenuSub({
  children,
  ...props
}: RadixDropdown.DropdownMenuSubProps): React.JSX.Element {
  return <RadixDropdown.Sub {...props}>{children}</RadixDropdown.Sub>
}

function DropdownMenuSubTrigger({
  className,
  children,
  ...props
}: RadixDropdown.DropdownMenuSubTriggerProps): React.JSX.Element {
  return (
    <RadixDropdown.SubTrigger
      className={cn(
        'flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none',
        'focus:bg-bg-subtle data-[state=open]:bg-bg-subtle',
        className
      )}
      style={{ color: 'var(--color-text)' }}
      {...props}
    >
      {children}
      <ChevronRight size={14} className="ml-auto" style={{ color: 'var(--color-text-muted)' }} />
    </RadixDropdown.SubTrigger>
  )
}

function DropdownMenuSubContent({
  className,
  ...props
}: RadixDropdown.DropdownMenuSubContentProps): React.JSX.Element {
  return (
    <RadixDropdown.Portal>
      <RadixDropdown.SubContent
        className={cn(
          'z-50 min-w-[160px] overflow-hidden rounded-md border p-1 shadow-md',
          'animate-in fade-in-0 zoom-in-95',
          className
        )}
        style={{
          backgroundColor: 'var(--color-bg)',
          borderColor: 'var(--color-border)',
          boxShadow: 'var(--shadow-md)'
        }}
        {...props}
      />
    </RadixDropdown.Portal>
  )
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuLabel,
  DropdownMenuCheckboxItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent
}
