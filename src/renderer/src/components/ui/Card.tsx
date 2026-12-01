import * as React from 'react'
import { cn } from '@renderer/lib/utils'

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'elevated' | 'flat'
  interactive?: boolean
}

function Card({
  className,
  variant = 'default',
  interactive = false,
  children,
  ...props
}: CardProps): React.JSX.Element {
  return (
    <div
      className={cn(
        'rounded-lg overflow-hidden bg-bg',
        variant === 'default' && 'border border-border',
        variant === 'elevated' && 'shadow-md',
        interactive && 'cursor-pointer transition-shadow hover:shadow-md',
        className
      )}
      {...props}
    >
      {children}
    </div>
  )
}

interface CardHeaderProps extends React.HTMLAttributes<HTMLDivElement> {
  title: string
  subtitle?: string
  action?: React.ReactNode
}

function CardHeader({
  title,
  subtitle,
  action,
  className,
  ...props
}: CardHeaderProps): React.JSX.Element {
  return (
    <div
      className={cn('flex items-start justify-between gap-4 px-4 pt-4 pb-3', className)}
      {...props}
    >
      <div className="min-w-0 flex-1">
        <h3
          className="text-sm font-semibold truncate text-text"
        >
          {title}
        </h3>
        {subtitle && (
          <p className="text-xs mt-0.5 truncate text-text-muted">
            {subtitle}
          </p>
        )}
      </div>
      {action != null && <div className="shrink-0">{action}</div>}
    </div>
  )
}

function CardBody({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return (
    <div className={cn('px-4 py-3', className)} {...props}>
      {children}
    </div>
  )
}

function CardFooter({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return (
    <div
      className={cn('flex items-center px-4 py-3 border-t border-border', className)}
      {...props}
    >
      {children}
    </div>
  )
}

export { Card, CardHeader, CardBody, CardFooter }
