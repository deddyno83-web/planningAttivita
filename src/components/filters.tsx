import type { ReactNode } from 'react'
import { Search, X } from 'lucide-react'
import { Input, NativeSelect } from './ui/input'
import { DateInput } from './DateInput'
import { Label } from './ui/label'
import { Button } from './ui/button'

export function FilterBar({ children, onReset, active }: { children: ReactNode; onReset: () => void; active: boolean }) {
  return (
    <div className="mb-4 flex flex-col gap-3 rounded-xl border bg-card p-3 sm:flex-row sm:flex-wrap sm:items-end">
      {children}
      {active && (
        <Button variant="ghost" size="sm" onClick={onReset} className="sm:ml-auto">
          <X /> Azzera filtri
        </Button>
      )}
    </div>
  )
}

export function SearchFilter({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="grid gap-1 sm:min-w-56 sm:flex-1">
      <Label htmlFor="f-search" className="text-xs text-muted-foreground">
        Cerca
      </Label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input id="f-search" className="pl-9" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      </div>
    </div>
  )
}

export function SelectFilter({
  id,
  label,
  value,
  onChange,
  options,
  allLabel = 'Tutti',
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  options: Array<[string, string]>
  allLabel?: string
}) {
  return (
    <div className="grid gap-1 sm:w-44">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{allLabel}</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </NativeSelect>
    </div>
  )
}

/** Filtro periodo: l'etichetta dichiara a quale data si riferisce. */
export function PeriodFilter({
  dateLabel,
  from,
  to,
  onChange,
}: {
  dateLabel: string
  from: string
  to: string
  onChange: (from: string, to: string) => void
}) {
  return (
    <fieldset className="grid gap-1">
      <legend className="mb-1 text-xs font-medium text-muted-foreground">Periodo ({dateLabel})</legend>
      <div className="flex items-center gap-2">
        <DateInput aria-label={`Dal (${dateLabel})`} value={from} onChange={(v) => onChange(v, to)} className="w-36" />
        <span className="text-sm text-muted-foreground">–</span>
        <DateInput aria-label={`Al (${dateLabel})`} value={to} onChange={(v) => onChange(from, v)} className="w-36" />
      </div>
    </fieldset>
  )
}
