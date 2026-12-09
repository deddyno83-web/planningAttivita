import type { Amount } from './types'
import { parseIso } from './dates'

// useGrouping 'always': 1.234,56 € anche sotto i 10.000 (lo stile CLDR italiano li omette).
const euro = new Intl.NumberFormat('it-IT', {
  style: 'currency',
  currency: 'EUR',
  useGrouping: 'always',
} as Intl.NumberFormatOptions)

export const NOT_DEFINED = 'Non definito'

export function formatEuro(value: Amount): string {
  if (value === null || value === undefined) return NOT_DEFINED
  return euro.format(value)
}

/** gg/mm/aaaa da data ISO "aaaa-mm-gg" o timestamp. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const { y, m, d } = parseIso(value)
    return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`
  }
  return new Intl.DateTimeFormat('it-IT', {
    timeZone: 'Europe/Rome',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(value))
}

/** gg/mm/aaaa hh:mm da timestamp. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  return new Intl.DateTimeFormat('it-IT', {
    timeZone: 'Europe/Rome',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
}

/**
 * Interpreta un importo digitato in formato italiano.
 * "" → null (non definito); "0" → 0; "1.234,56" → 1234.56; "1234.5" → 1234.5.
 * Restituisce undefined se il testo non è un importo valido.
 */
export function parseAmountInput(raw: string): Amount | undefined {
  const s = raw.trim().replace(/€/g, '').replace(/\s/g, '')
  if (s === '') return null
  let normalized: string
  if (s.includes(',')) {
    normalized = s.replace(/\./g, '').replace(',', '.')
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    normalized = s.replace(/\./g, '')
  } else {
    normalized = s
  }
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return undefined
  const n = Number(normalized)
  if (!Number.isFinite(n) || n < 0 || n >= 1e10) return undefined
  return Math.round(n * 100) / 100
}

/** Valore per un campo input a partire da un importo. */
export function amountToInput(value: Amount): string {
  if (value === null || value === undefined) return ''
  return value.toFixed(2).replace('.', ',')
}
