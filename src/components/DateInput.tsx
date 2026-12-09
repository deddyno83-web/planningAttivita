import { useEffect, useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { daysInMonth, toIso } from '@/lib/dates'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'

/** "gg/mm/aaaa" → "aaaa-mm-gg"; "" → ""; non valida → null. */
export function parseItalianDate(text: string): string | null {
  const s = text.trim()
  if (s === '') return ''
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s)
  if (!m) return null
  const d = Number(m[1])
  const mo = Number(m[2])
  const y = Number(m[3])
  if (mo < 1 || mo > 12 || y < 1900 || y > 2200 || d < 1 || d > daysInMonth(y, mo)) return null
  return toIso(y, mo, d)
}

/**
 * Campo data sempre in formato gg/mm/aaaa (indipendente dalla lingua del
 * browser), con calendario nativo opzionale. Valore esterno in ISO.
 */
export function DateInput({
  id,
  value,
  onChange,
  className,
  'aria-label': ariaLabel,
  'aria-describedby': describedBy,
}: {
  id?: string
  value: string
  onChange: (iso: string) => void
  className?: string
  'aria-label'?: string
  'aria-describedby'?: string
}) {
  const [text, setText] = useState(value ? formatDate(value) : '')
  const [invalid, setInvalid] = useState(false)
  const pickerRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    // sincronizza quando il valore cambia dall'esterno
    if (parseItalianDate(text) !== value) {
      setText(value ? formatDate(value) : '')
      setInvalid(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  const commit = (t: string) => {
    const iso = parseItalianDate(t)
    if (iso === null) {
      setInvalid(true)
      return
    }
    setInvalid(false)
    if (iso !== value) onChange(iso)
  }

  return (
    <div className={cn('relative w-full sm:w-40', className)}>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        placeholder="gg/mm/aaaa"
        autoComplete="off"
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          const iso = parseItalianDate(e.target.value)
          if (iso !== null) {
            setInvalid(false)
            if (iso !== value) onChange(iso)
          }
        }}
        onBlur={(e) => commit(e.target.value)}
        className="flex h-9 w-full rounded-md border border-input bg-card py-1 pl-3 pr-9 text-sm tabular shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive"
      />
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-muted-foreground hover:text-foreground"
        onClick={() => {
          const el = pickerRef.current
          if (!el) return
          try {
            el.showPicker()
          } catch {
            el.focus()
          }
        }}
      >
        <CalendarDays className="size-4" />
      </button>
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 right-0 h-0 w-0 opacity-0"
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          setText(e.target.value ? formatDate(e.target.value) : '')
          setInvalid(false)
        }}
      />
      {invalid && <span className="sr-only" role="alert">Data non valida, usa il formato gg/mm/aaaa</span>}
    </div>
  )
}
