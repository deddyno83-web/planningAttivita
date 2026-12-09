import { useId, useState, type ReactNode } from 'react'
import { AlertTriangle, Inbox, Info, Lock, RefreshCw } from 'lucide-react'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Skeleton } from './ui/skeleton'
import { amountToInput, formatEuro, parseAmountInput } from '@/lib/format'
import {
  CONTRACT_STATUS,
  CONTRACT_TONE,
  MONTHLY_STATUS,
  MONTHLY_TONE,
  QUOTE_STATUS,
  QUOTE_TONE,
} from '@/lib/labels'
import type { Amount, ContractStatus, MonthlyStatus, QuoteStatus } from '@/lib/types'
import { cn } from '@/lib/utils'

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-card px-6 py-12 text-center">
      <Inbox className="size-8 text-muted-foreground" aria-hidden="true" />
      <p className="font-medium">{title}</p>
      {description && <p className="max-w-md text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RefreshCw /> Riprova
        </Button>
      )}
    </div>
  )
}

export function LoadingState({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2" role="status" aria-label="Caricamento in corso">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
      <span className="sr-only">Caricamento…</span>
    </div>
  )
}

export function QuoteStatusBadge({ status }: { status: QuoteStatus }) {
  return <Badge tone={QUOTE_TONE[status]}>{QUOTE_STATUS[status]}</Badge>
}
export function ContractStatusBadge({ status }: { status: ContractStatus }) {
  return <Badge tone={CONTRACT_TONE[status]}>{CONTRACT_STATUS[status]}</Badge>
}
export function MonthlyStatusBadge({ status }: { status: MonthlyStatus }) {
  return <Badge tone={MONTHLY_TONE[status]}>{MONTHLY_STATUS[status]}</Badge>
}

/** Importo; "Non definito" in grigio corsivo, distinto da 0,00 €. */
export function Money({ value, className }: { value: Amount | undefined; className?: string }) {
  if (value === null || value === undefined) {
    return <span className={cn('text-muted-foreground italic', className)}>Non definito</span>
  }
  return <span className={cn('tabular whitespace-nowrap', className)}>{formatEuro(value)}</span>
}

export function PrivateBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 ring-1 ring-inset ring-violet-200">
      <Lock className="size-3" aria-hidden="true" /> Riservato
    </span>
  )
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
  className,
}: {
  label: ReactNode
  htmlFor: string
  hint?: ReactNode
  error?: string | null
  required?: boolean
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('grid content-start gap-1.5', className)}>
      <Label htmlFor={htmlFor}>
        {label}
        {required && (
          <span className="text-destructive" aria-hidden="true">
            {' '}
            *
          </span>
        )}
      </Label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} className="text-xs text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${htmlFor}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

/** Stato di un campo importo: testo digitato + valore interpretato. */
export interface AmountState {
  text: string
  value: Amount | undefined // undefined = testo non valido
}
export function amountState(v: Amount): AmountState {
  return { text: amountToInput(v), value: v }
}

export function AmountInput({
  id,
  label,
  state,
  onChange,
  isPrivate,
  hint = 'Lascia vuoto se non ancora definito (diverso da 0).',
}: {
  id: string
  label: string
  state: AmountState
  onChange: (s: AmountState) => void
  isPrivate?: boolean
  hint?: string
}) {
  const invalid = state.value === undefined
  return (
    <Field
      label={
        <span className="inline-flex items-center gap-2">
          {label} {isPrivate && <PrivateBadge />}
        </span>
      }
      htmlFor={id}
      hint={hint}
      error={invalid ? 'Importo non valido. Esempio: 1.250,00' : null}
    >
      <div className="relative">
        <Input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          placeholder="Non definito"
          value={state.text}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-error` : `${id}-hint`}
          onChange={(e) => onChange({ text: e.target.value, value: parseAmountInput(e.target.value) })}
          className="pr-8 text-right tabular"
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
          €
        </span>
      </div>
    </Field>
  )
}

/** Spiegazione espandibile, accessibile da tastiera. */
export function Explain({ children, label = 'Come è calcolato' }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="text-xs text-muted-foreground">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1 rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Info className="size-3.5" aria-hidden="true" /> {label}
      </button>
      {open && (
        <div id={id} className="mt-1.5 leading-relaxed">
          {children}
        </div>
      )}
    </div>
  )
}

export function ConflictBanner({ onReload }: { onReload: () => void }) {
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between">
      <span className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        Questo record è stato modificato da qualcun altro dopo che l'hai aperto. Ricaricalo prima di salvare per non sovrascrivere il suo lavoro.
      </span>
      <Button size="sm" variant="outline" onClick={onReload}>
        <RefreshCw /> Ricarica
      </Button>
    </div>
  )
}

export function TotalLine({ label, sum }: { label: string; sum: { total: number; missing: number } }) {
  return (
    <span>
      {label}: <Money value={sum.total} className="font-medium" />
      {sum.missing > 0 && <span className="text-xs text-muted-foreground"> ({sum.missing} non definiti, esclusi)</span>}
    </span>
  )
}
