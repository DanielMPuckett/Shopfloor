import * as React from 'react'
import { Toaster as SonnerToaster, toast as sonnerToast } from 'sonner'
import { useAppStore } from '@stores/appStore'

export interface ToastOptions {
  description?: string
  action?: {
    label: string
    onClick: () => void
  }
  duration?: number
}

export const toast = {
  success: (message: string, options?: ToastOptions) =>
    sonnerToast.success(message, {
      description: options?.description,
      action: options?.action
        ? { label: options.action.label, onClick: options.action.onClick }
        : undefined,
      duration: options?.duration ?? 4000
    }),
  error: (message: string, options?: ToastOptions) =>
    sonnerToast.error(message, {
      description: options?.description,
      action: options?.action
        ? { label: options.action.label, onClick: options.action.onClick }
        : undefined,
      duration: options?.duration ?? 4000
    }),
  warning: (message: string, options?: ToastOptions) =>
    sonnerToast.warning(message, {
      description: options?.description,
      action: options?.action
        ? { label: options.action.label, onClick: options.action.onClick }
        : undefined,
      duration: options?.duration ?? 4000
    }),
  info: (message: string, options?: ToastOptions) =>
    sonnerToast.info(message, {
      description: options?.description,
      action: options?.action
        ? { label: options.action.label, onClick: options.action.onClick }
        : undefined,
      duration: options?.duration ?? 4000
    }),
  dismiss: sonnerToast.dismiss
}

export function ToastProvider(): React.JSX.Element {
  const theme = useAppStore((s) => s.theme)

  return (
    <SonnerToaster
      theme={theme}
      position="bottom-right"
      toastOptions={{
        style: {
          background: 'var(--color-bg)',
          border: '1px solid var(--color-border)',
          color: 'var(--color-text)',
          fontFamily: 'var(--font-sans)'
        }
      }}
      richColors
      closeButton
    />
  )
}
