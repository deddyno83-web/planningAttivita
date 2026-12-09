import type { Amount } from './types'

/** Somma di importi che distingue i valori mancanti (mai trattati come zero). */
export interface AmountSum {
  /** Somma dei soli importi definiti, in euro. */
  total: number
  /** Numero di importi definiti sommati. */
  defined: number
  /** Numero di record con importo non definito (esclusi dalla somma). */
  missing: number
}

export function sumAmounts(values: Amount[]): AmountSum {
  let cents = 0
  let defined = 0
  let missing = 0
  for (const v of values) {
    if (v === null || v === undefined) {
      missing++
    } else {
      cents += Math.round(v * 100)
      defined++
    }
  }
  return { total: cents / 100, defined, missing }
}

export function toNumberOrNull(v: unknown): Amount {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}
