import type * as React from 'react'
import { AlertDialog as P } from 'radix-ui'
import { buttonVariants } from './button'
import { cn } from '@/lib/utils'

interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: React.ReactNode
  confirmLabel?: string
  destructive?: boolean
  onConfirm: () => void
  /** Contenuto extra sotto la descrizione (es. una scelta). */
  children?: React.ReactNode
}

/** Finestra di conferma accessibile (focus trap, Esc per annullare). */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Conferma',
  destructive = false,
  onConfirm,
  children,
}: ConfirmDialogProps) {
  return (
    <P.Root open={open} onOpenChange={onOpenChange}>
      <P.Portal>
        <P.Overlay className="fixed inset-0 z-50 bg-slate-950/40" />
        <P.Content className="fixed left-1/2 top-1/2 z-50 grid w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl border bg-card p-6 shadow-xl">
          <P.Title className="text-lg font-semibold">{title}</P.Title>
          <P.Description className="text-sm text-muted-foreground">{description}</P.Description>
          {children}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <P.Cancel className={buttonVariants({ variant: 'outline' })}>Annulla</P.Cancel>
            <P.Action
              className={cn(buttonVariants({ variant: destructive ? 'destructive' : 'default' }))}
              onClick={onConfirm}
            >
              {confirmLabel}
            </P.Action>
          </div>
        </P.Content>
      </P.Portal>
    </P.Root>
  )
}
