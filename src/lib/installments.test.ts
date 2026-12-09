import { describe, expect, it } from 'vitest'
import { contract, emptyDataset, monthly } from './fixtures.test-utils'
import { installmentsOf, paidInstallmentsBetween, unpaidInstallments } from './installments'
import { buildReport, monthPeriods } from './report'

const item = monthly('m1', { contract_id: 'k1', start_date: '2026-01-10', renewal_day: 10, status: 'attivo', end_date: null })

describe('rate mensili', () => {
  it('scadenze arrivate da saldare, saldate nello storico, la prossima in arrivo', () => {
    const r = installmentsOf(item, 30, [{ item_id: 'm1', due_date: '2026-01-10', paid_on: '2026-01-15', amount_mine: 25 }], '2026-03-10')
    expect(r.map((i) => [i.due, i.state, i.amount])).toEqual([
      ['2026-01-10', 'saldata', 25],
      ['2026-02-10', 'da_saldare', 30],
      ['2026-03-10', 'da_saldare', 30],
      ['2026-04-10', 'prossima', 30],
    ])
  })

  it('una rata non saldata resta aperta anche mesi dopo', () => {
    const r = installmentsOf(item, 30, [], '2026-06-01')
    expect(r.filter((i) => i.state === 'da_saldare').map((i) => i.due)).toEqual(['2026-01-10', '2026-02-10', '2026-03-10', '2026-04-10', '2026-05-10'])
  })

  it('voce terminata: nessuna prossima rata, ma le vecchie restano da saldare', () => {
    const t = { ...item, status: 'terminato' as const, end_date: '2026-02-28' }
    const r = installmentsOf(t, 30, [], '2026-06-01')
    expect(r.map((i) => i.state)).toEqual(['da_saldare', 'da_saldare'])
  })

  it('elenco da saldare e saldato nel report', () => {
    const ds = emptyDataset()
    ds.contracts = [contract('k1')]
    ds.monthly = [item]
    ds.monthlyPrivate.set('m1', { item_id: 'm1', monthly_mine: 30, version: 1, updated_at: '' })
    ds.monthlyPayments.set('m1', [{ item_id: 'm1', due_date: '2026-01-10', paid_on: '2026-02-03', amount_mine: null }])
    expect(unpaidInstallments(ds, '2026-02-20').map((i) => [i.due, i.contract?.id])).toEqual([['2026-02-10', 'k1']])
    expect(paidInstallmentsBetween(ds, '2026-02-01', '2026-03-01')).toBe(30)
    const rep = buildReport(ds, monthPeriods(2026), '2026-02-20')
    expect(rep.rows[1].paid).toBe(30)
    expect(rep.rows[0].paid).toBe(0)
  })
})
