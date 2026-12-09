import { addMonthsClamped, daysInMonth, parseIso, toIso, type IsoDate } from './dates'
import type { MonthlyItem } from './types'

/*
 * REGOLE DEI RINNOVI (documentate anche nel README e nell'interfaccia)
 *
 * - Ogni voce mensile ha un "giorno di rinnovo" (1–31).
 * - In ogni mese la scadenza cade in quel giorno; se il mese è più corto
 *   (es. giorno 31 ad aprile, o 29–31 a febbraio) la scadenza cade
 *   nell'ULTIMO giorno del mese. Il mese successivo si torna al giorno
 *   originale: giorno 31 → 31/01, 28/02 (29 nei bisestili), 31/03, 30/04…
 * - La prima scadenza è la prima occorrenza uguale o successiva alla data
 *   di inizio; nessuna scadenza dopo l'eventuale data di fine.
 * - Una scadenza NON indica un pagamento avvenuto.
 */

type RenewalFields = Pick<MonthlyItem, 'start_date' | 'end_date' | 'renewal_day'>

export function renewalInMonth(year: number, month: number, renewalDay: number): IsoDate {
  return toIso(year, month, Math.min(renewalDay, daysInMonth(year, month)))
}

/** Scadenze nell'intervallo [from, toExclusive), nel rispetto di inizio e fine. */
export function renewalsBetween(item: RenewalFields, from: IsoDate, toExclusive: IsoDate): IsoDate[] {
  const lower = from > item.start_date ? from : item.start_date
  const out: IsoDate[] = []
  if (lower >= toExclusive) return out
  let { y, m } = parseIso(lower)
  // al massimo 1200 mesi per sicurezza
  for (let i = 0; i < 1200; i++) {
    const occ = renewalInMonth(y, m, item.renewal_day)
    if (occ >= toExclusive) break
    if (item.end_date && occ > item.end_date) break
    if (occ >= lower) out.push(occ)
    m++
    if (m > 12) {
      m = 1
      y++
    }
  }
  return out
}

/** Prossima scadenza dalla data indicata (inclusa), oppure null. */
export function nextRenewal(item: RenewalFields, from: IsoDate): IsoDate | null {
  const horizon = addMonthsClamped(from > item.start_date ? from : item.start_date, 2)
  return renewalsBetween(item, from, horizon)[0] ?? null
}

/** Voce che concorre ai totali mensili attivi alla data indicata. */
export function isActiveOn(item: Pick<MonthlyItem, 'status' | 'start_date' | 'end_date'>, date: IsoDate): boolean {
  return (
    item.status === 'attivo' &&
    item.start_date <= date &&
    (item.end_date === null || item.end_date >= date)
  )
}
