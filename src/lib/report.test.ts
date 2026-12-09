import { describe, expect, it } from 'vitest'
import { contract, emptyDataset, monthly } from './fixtures.test-utils'
import { buildReport, monthPeriods, reportYears, unpaidContracts, yearPeriods } from './report'
import type { ContractPrivate } from './types'

const TODAY = '2026-12-09'

function priv(id: string, p: Partial<ContractPrivate>): ContractPrivate {
  return { contract_id: id, agreed_mine: null, final_mine: null, paid_mine: false, paid_mine_on: null, version: 1, updated_at: '', ...p }
}

function dataset() {
  const ds = emptyDataset()
  ds.contracts = [
    contract('k1', { status: 'chiuso', accepted_on: '2026-03-10' }), // una tantum saldato
    contract('k2', { status: 'chiuso', accepted_on: '2026-03-20' }), // una tantum da saldare, finale ≠ concordato
    contract('k3', { status: 'attivo', accepted_on: '2026-11-05' }), // con canone
    contract('k4', { status: 'chiuso', accepted_on: '2025-07-01' }), // anno precedente, importo mio non definito
  ]
  ds.contractPrivate.set('k1', priv('k1', { agreed_mine: 1000, paid_mine: true, paid_mine_on: '2026-04-02' }))
  ds.contractPrivate.set('k2', priv('k2', { agreed_mine: 500, final_mine: 650 }))
  ds.contractPrivate.set('k3', priv('k3', { agreed_mine: 200 }))
  ds.monthly = [
    // 40 €/mese dal 15/11/2026, rinnovo il 15
    monthly('m1', { contract_id: 'k3', status: 'attivo', start_date: '2026-11-15', renewal_day: 15 }),
    // terminato: 31/01 → 31/03/2026, giorno 31 (febbraio → 28)
    monthly('m2', { contract_id: 'k3', status: 'terminato', start_date: '2026-01-31', end_date: '2026-03-31', renewal_day: 31 }),
  ]
  ds.monthlyPrivate.set('m1', { item_id: 'm1', monthly_mine: 40, version: 1, updated_at: '' })
  ds.monthlyPrivate.set('m2', { item_id: 'm2', monthly_mine: 10.1, version: 1, updated_at: '' })
  return ds
}

describe('report personale', () => {
  it('mesi: una tantum per data di accettazione, mensili per scadenza, saldato per data del saldo', () => {
    const { rows, totals } = buildReport(dataset(), monthPeriods(2026), TODAY)
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r]))
    // gennaio, febbraio: solo m2
    expect(byKey['2026-01'].monthly.total).toBe(10.1)
    expect(byKey['2026-02'].monthly.total).toBe(10.1)
    // marzo: k1 1000 + k2 650 (finale) + m2 10,10
    expect(byKey['2026-03'].oneOff).toEqual({ total: 1650, defined: 2, missing: 0 })
    expect(byKey['2026-03'].total).toBe(1660.1)
    // aprile: m2 terminato, saldo di k1
    expect(byKey['2026-04'].monthly.total).toBe(0)
    expect(byKey['2026-04'].paid).toBe(1000)
    // novembre: k3 200 + m1 40; dicembre: m1 40
    expect(byKey['2026-11'].total).toBe(240)
    expect(byKey['2026-12'].total).toBe(40)
    expect(byKey['2026-12'].forecast).toBe(false)
    expect(totals.oneOff.total).toBe(1850)
    expect(totals.monthly.total).toBe(110.3) // 3 × 10,10 + 2 × 40, senza errori di arrotondamento
    expect(totals.paid).toBe(1000)
  })

  it('anni: l’anno con importo mio mancante lo segnala senza contarlo zero', () => {
    const ds = dataset()
    const { rows } = buildReport(ds, yearPeriods(reportYears(ds, TODAY)), TODAY)
    expect(rows.map((r) => r.key)).toEqual(['2025', '2026'])
    expect(rows[0].oneOff).toEqual({ total: 0, defined: 0, missing: 1 })
    expect(rows[1].total).toBe(1960.3)
  })

  it('periodi futuri sono previsione', () => {
    const { rows } = buildReport(dataset(), monthPeriods(2027), TODAY)
    expect(rows.every((r) => r.forecast)).toBe(true)
    expect(rows[0].monthly.total).toBe(40)
  })

  it('da saldare: solo contratti con parte mia definita e non saldata', () => {
    expect(unpaidContracts(dataset()).map((u) => [u.contract.id, u.amount])).toEqual([
      ['k2', 650],
      ['k3', 200],
    ])
  })
})
