// Le date "solo giorno" sono stringhe ISO "aaaa-mm-gg" e si trattano senza
// fuso orario, per evitare slittamenti di un giorno.

export type IsoDate = string

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/

export function parseIso(d: IsoDate): { y: number; m: number; d: number } {
  const match = ISO_RE.exec(d)
  if (!match) throw new Error(`Data non valida: ${d}`)
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) }
}

export function toIso(y: number, m: number, d: number): IsoDate {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** Data odierna nel fuso Europe/Rome. */
export function todayIso(now: Date = new Date()): IsoDate {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Rome',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
  return parts // en-CA produce già aaaa-mm-gg
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const { y, m, d } = parseIso(date)
  const t = new Date(Date.UTC(y, m - 1, d + days))
  return toIso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())
}

/** Aggiunge mesi con "clamp" all'ultimo giorno del mese (31/01 + 1 mese = 28/29 febbraio). */
export function addMonthsClamped(date: IsoDate, months: number): IsoDate {
  const { y, m, d } = parseIso(date)
  const total = y * 12 + (m - 1) + months
  const ny = Math.floor(total / 12)
  const nm = (total % 12) + 1
  return toIso(ny, nm, Math.min(d, daysInMonth(ny, nm)))
}

/** Differenza in giorni (b - a). */
export function diffDays(a: IsoDate, b: IsoDate): number {
  const pa = parseIso(a)
  const pb = parseIso(b)
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86_400_000)
}

/** Estrae la data (Europe/Rome) da un timestamp ISO completo. */
export function timestampToIsoDate(ts: string): IsoDate {
  return todayIso(new Date(ts))
}
