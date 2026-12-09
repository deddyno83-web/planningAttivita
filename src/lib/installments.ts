import { addDays, timestampToIsoDate, type IsoDate } from './dates'
import { nextRenewal, renewalsBetween } from './renewals'
import type { Contract, Dataset, MonthlyItem, MonthlyPayment } from './types'

/*
 * RATE MENSILI (solo amministratore)
 *
 * Ogni scadenza di una voce mensile è una "rata" con la mia quota.
 * - Le scadenze già arrivate (fino a oggi compreso) e non segnate restano
 *   DA SALDARE, anche se ne arrivano di nuove: non spariscono finché non le
 *   segni "saldata a me".
 * - Quelle segnate passano nello STORICO, con la data del saldo e la quota di
 *   quel momento.
 * - La PROSSIMA scadenza (dopo oggi) è mostrata come in arrivo.
 * Una voce terminata senza data di fine si considera finita all'ultima modifica.
 */

export type InstallmentState = 'saldata' | 'da_saldare' | 'prossima'

export interface Installment {
  item: MonthlyItem
  due: IsoDate
  state: InstallmentState
  /** Quota: quella registrata al saldo, altrimenti la quota attuale della voce. */
  amount: number | null
  paidOn: IsoDate | null
}

function itemEnd(m: MonthlyItem): IsoDate | null {
  if (m.end_date) return m.end_date
  return m.status === 'terminato' ? timestampToIsoDate(m.updated_at) : null
}

export function installmentsOf(item: MonthlyItem, mine: number | null, payments: MonthlyPayment[], today: IsoDate): Installment[] {
  const bounded = { ...item, end_date: itemEnd(item) }
  const paid = new Map(payments.map((p) => [p.due_date, p]))
  const dues = renewalsBetween(bounded, item.start_date, addDays(today, 1))
  const out: Installment[] = dues.map((due) => {
    const p = paid.get(due)
    return p
      ? { item, due, state: 'saldata', amount: p.amount_mine ?? mine, paidOn: p.paid_on }
      : { item, due, state: 'da_saldare', amount: mine, paidOn: null }
  })
  // rate segnate su date che non sono più scadenze (es. giorno di rinnovo cambiato): restano nello storico
  for (const p of payments) {
    if (!dues.includes(p.due_date)) out.push({ item, due: p.due_date, state: 'saldata', amount: p.amount_mine ?? mine, paidOn: p.paid_on })
  }
  if (item.status !== 'terminato') {
    const next = nextRenewal(bounded, addDays(today, 1))
    if (next) out.push({ item, due: next, state: 'prossima', amount: mine, paidOn: null })
  }
  return out.sort((a, b) => a.due.localeCompare(b.due))
}

export function itemInstallments(ds: Dataset, item: MonthlyItem, today: IsoDate): Installment[] {
  return installmentsOf(item, ds.monthlyPrivate.get(item.id)?.monthly_mine ?? null, ds.monthlyPayments.get(item.id) ?? [], today)
}

export interface UnpaidInstallment extends Installment {
  contract: Contract | undefined
}

/** Tutte le rate arrivate a scadenza e non ancora saldate, dalla più vecchia. */
export function unpaidInstallments(ds: Dataset, today: IsoDate): UnpaidInstallment[] {
  const contracts = new Map(ds.contracts.map((c) => [c.id, c]))
  return ds.monthly
    .flatMap((m) => itemInstallments(ds, m, today).filter((i) => i.state === 'da_saldare'))
    .filter((i) => i.amount === null || i.amount > 0)
    .map((i) => ({ ...i, contract: contracts.get(i.item.contract_id) }))
    .sort((a, b) => a.due.localeCompare(b.due))
}

/** Rate saldate con data del saldo nell'intervallo [from, to). */
export function paidInstallmentsBetween(ds: Dataset, from: IsoDate, to: IsoDate): number {
  let cents = 0
  for (const m of ds.monthly) {
    const mine = ds.monthlyPrivate.get(m.id)?.monthly_mine ?? null
    for (const p of ds.monthlyPayments.get(m.id) ?? []) {
      if (p.paid_on < from || p.paid_on >= to) continue
      const v = p.amount_mine ?? mine
      if (v !== null) cents += Math.round(v * 100)
    }
  }
  return cents / 100
}
