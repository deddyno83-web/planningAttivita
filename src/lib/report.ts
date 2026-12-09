import { timestampToIsoDate, toIso, type IsoDate } from './dates'
import { sumAmounts, type AmountSum } from './money'
import { contractDate, contractValue } from './metrics'
import { renewalsBetween } from './renewals'
import { paidInstallmentsBetween } from './installments'
import type { Contract, Dataset, MonthlyItem } from './types'

/*
 * REPORT PERSONALE (solo amministratore)
 *
 * - Una tantum: per ogni contratto (attivo o chiuso) la mia parte vale
 *   l'importo finale mio se indicato, altrimenti il concordato mio. Cade nel
 *   periodo della data di accettazione (se assente, data di creazione).
 * - Mensili: per ogni voce mensile, la mia quota mensile × le scadenze che
 *   cadono nel periodo (stesse regole dei rinnovi, inizio e fine compresi).
 *   Una voce terminata senza data di fine si considera finita all'ultima modifica.
 * - Saldato da Creact: contratti segnati "saldato a me" (parte una tantum) e
 *   rate mensili segnate saldate, nel periodo della data del saldo.
 * - I periodi che iniziano dopo oggi sono una PREVISIONE, non denaro ricevuto.
 * - Gli importi non definiti non valgono zero: sono contati a parte.
 */

export interface ReportPeriod {
  key: string
  label: string
  from: IsoDate
  /** Escluso. */
  to: IsoDate
}

export interface ReportRow extends ReportPeriod {
  oneOff: AmountSum
  monthly: AmountSum
  /** Una tantum + mensili (solo importi definiti). */
  total: number
  paid: number
  /** Il periodo inizia dopo oggi: valori previsti. */
  forecast: boolean
}

export interface ReportTotals {
  oneOff: AmountSum
  monthly: AmountSum
  total: number
  paid: number
}

export interface UnpaidContract {
  contract: Contract
  amount: number | null
}

const MONTHS = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre']

export function monthPeriods(year: number): ReportPeriod[] {
  return MONTHS.map((label, i) => ({
    key: `${year}-${String(i + 1).padStart(2, '0')}`,
    label: `${label} ${year}`,
    from: toIso(year, i + 1, 1),
    to: i === 11 ? toIso(year + 1, 1, 1) : toIso(year, i + 2, 1),
  }))
}

export function yearPeriods(years: number[]): ReportPeriod[] {
  return years.map((y) => ({ key: String(y), label: String(y), from: toIso(y, 1, 1), to: toIso(y + 1, 1, 1) }))
}

function itemEnd(m: MonthlyItem): IsoDate | null {
  if (m.end_date) return m.end_date
  return m.status === 'terminato' ? timestampToIsoDate(m.updated_at) : null
}

/** Anni in cui c'è almeno un dato (contratti, saldi o scadenze mensili), più l'anno corrente. */
export function reportYears(ds: Dataset, today: IsoDate): number[] {
  const years = new Set<number>([Number(today.slice(0, 4))])
  for (const c of ds.contracts) years.add(Number(contractDate(c).slice(0, 4)))
  for (const p of ds.contractPrivate.values()) if (p.paid_mine_on) years.add(Number(p.paid_mine_on.slice(0, 4)))
  for (const m of ds.monthly) {
    const startY = Number(m.start_date.slice(0, 4))
    const end = itemEnd(m)
    const endY = end ? Number(end.slice(0, 4)) : Number(today.slice(0, 4))
    for (let y = startY; y <= Math.max(startY, endY); y++) years.add(y)
  }
  return [...years].sort((a, b) => a - b)
}

function mineOf(ds: Dataset, c: Contract): number | null {
  const p = ds.contractPrivate.get(c.id)
  return contractValue(p?.final_mine, p?.agreed_mine)
}

function cents(v: number): number {
  return Math.round(v * 100)
}

export function buildReport(ds: Dataset, periods: ReportPeriod[], today: IsoDate): { rows: ReportRow[]; totals: ReportTotals } {
  const rows = periods.map<ReportRow>((p) => {
    const contracts = ds.contracts.filter((c) => {
      const d = contractDate(c)
      return d >= p.from && d < p.to
    })
    const oneOff = sumAmounts(contracts.map((c) => mineOf(ds, c)))

    const monthlyValues: Array<number | null> = []
    for (const m of ds.monthly) {
      const n = renewalsBetween({ ...m, end_date: itemEnd(m) }, p.from, p.to).length
      if (n === 0) continue
      const mine = ds.monthlyPrivate.get(m.id)?.monthly_mine ?? null
      monthlyValues.push(mine === null ? null : (cents(mine) * n) / 100)
    }
    const monthly = sumAmounts(monthlyValues)

    let paidCents = 0
    for (const c of ds.contracts) {
      const priv = ds.contractPrivate.get(c.id)
      if (!priv?.paid_mine || !priv.paid_mine_on) continue
      if (priv.paid_mine_on < p.from || priv.paid_mine_on >= p.to) continue
      const v = mineOf(ds, c)
      if (v !== null) paidCents += cents(v)
    }

    paidCents += Math.round(paidInstallmentsBetween(ds, p.from, p.to) * 100)

    return {
      ...p,
      oneOff,
      monthly,
      total: (cents(oneOff.total) + cents(monthly.total)) / 100,
      paid: paidCents / 100,
      forecast: p.from > today,
    }
  })

  const add = (a: AmountSum, b: AmountSum): AmountSum => ({
    total: (cents(a.total) + cents(b.total)) / 100,
    defined: a.defined + b.defined,
    missing: a.missing + b.missing,
  })
  const zero: AmountSum = { total: 0, defined: 0, missing: 0 }
  const totals = rows.reduce<ReportTotals>(
    (t, r) => ({
      oneOff: add(t.oneOff, r.oneOff),
      monthly: add(t.monthly, r.monthly),
      total: (cents(t.total) + cents(r.total)) / 100,
      paid: (cents(t.paid) + cents(r.paid)) / 100,
    }),
    { oneOff: zero, monthly: zero, total: 0, paid: 0 },
  )
  return { rows, totals }
}

/** Contratti con una mia parte una tantum non ancora segnata come saldata. */
export function unpaidContracts(ds: Dataset): UnpaidContract[] {
  return ds.contracts
    .filter((c) => !ds.contractPrivate.get(c.id)?.paid_mine)
    .map((c) => ({ contract: c, amount: mineOf(ds, c) }))
    .filter((u) => u.amount !== null && u.amount > 0)
    .sort((a, b) => contractDate(a.contract).localeCompare(contractDate(b.contract)))
}
