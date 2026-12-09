import { describe, expect, it } from 'vitest'
import { client, contract, emptyDataset, monthly, quote } from './fixtures.test-utils'
import { computeDashboard } from './metrics'

const TODAY = '2026-12-09'

function dataset() {
  const ds = emptyDataset()
  ds.clients = [client('c1')]
  ds.quotes = [
    quote('q1', { status: 'bozza', amount_creact: 1000 }),
    quote('q2', { status: 'inviato', amount_creact: null }), // non definito
    quote('q3', { status: 'accettato', amount_creact: 5000 }), // convertito
    quote('q4', { status: 'rifiutato', amount_creact: 9999 }),
  ]
  ds.contracts = [
    contract('k1', { quote_id: 'q3', status: 'attivo', agreed_creact: 5000 }),
    contract('k2', { status: 'attivo', agreed_creact: 0 }), // zero definito
    contract('k3', { status: 'chiuso', agreed_creact: 2000, final_creact: null }),
    contract('k4', { status: 'chiuso', agreed_creact: 1000, final_creact: 1100 }),
    contract('k5', { status: 'chiuso', agreed_creact: null }),
  ]
  ds.monthly = [
    monthly('m1', { status: 'attivo', amount_creact: 100, renewal_day: 31 }),
    monthly('m2', { status: 'terminato', amount_creact: 500 }), // non conta
    monthly('m3', { status: 'attivo', amount_creact: 50, start_date: '2027-02-01', renewal_day: 15 }), // futuro
    monthly('m4', { status: 'attivo', amount_creact: null, renewal_day: 20 }),
    monthly('m5', { status: 'terminato', amount_creact: 80, end_date: '2026-06-30' }),
  ]
  ds.quotePrivate.set('q1', { quote_id: 'q1', amount_mine: 300, proposed_monthly_mine: null, version: 1, updated_at: '' })
  ds.quotePrivate.set('q2', { quote_id: 'q2', amount_mine: 200, proposed_monthly_mine: null, version: 1, updated_at: '' })
  ds.quotePrivate.set('q3', { quote_id: 'q3', amount_mine: 1500, proposed_monthly_mine: null, version: 1, updated_at: '' })
  ds.contractPrivate.set('k1', { contract_id: 'k1', agreed_mine: 1500, final_mine: null, paid_mine: false, paid_mine_on: null, version: 1, updated_at: '' })
  ds.contractPrivate.set('k4', { contract_id: 'k4', agreed_mine: 400, final_mine: 450, paid_mine: true, paid_mine_on: '2026-11-30', version: 1, updated_at: '' })
  ds.monthlyPrivate.set('m1', { item_id: 'm1', monthly_mine: 40, version: 1, updated_at: '' })
  ds.monthlyPrivate.set('m4', { item_id: 'm4', monthly_mine: 10, version: 1, updated_at: '' })
  return ds
}

describe('conteggi dashboard', () => {
  const d = computeDashboard(dataset(), 'admin', TODAY)

  it('preventivi aperti: bozza+inviato, mancanti non trattati come zero', () => {
    expect(d.openQuotes.count).toBe(2)
    expect(d.openQuotes.creact).toEqual({ total: 1000, defined: 1, missing: 1 })
    expect(d.openQuotes.mine).toEqual({ total: 500, defined: 2, missing: 0 })
  })

  it('preventivo convertito non contato due volte', () => {
    // q3 (accettato, 5000) non è tra gli aperti; il valore compare solo nel contratto k1.
    expect(d.openQuotes.creact.total).not.toBeGreaterThanOrEqual(5000)
    expect(d.activeContracts.creact.total).toBe(5000)
  })

  it('contratti attivi: stato attivo; zero definito ≠ mancante', () => {
    expect(d.activeContracts.count).toBe(2)
    expect(d.activeContracts.creact).toEqual({ total: 5000, defined: 2, missing: 0 })
    expect(d.activeContracts.mine).toEqual({ total: 1500, defined: 1, missing: 1 })
  })

  it('chiusi: importo finale se presente, altrimenti concordato; mancanti segnalati', () => {
    // k3 → 2000 (concordato), k4 → 1100 (finale), k5 → non definito
    expect(d.closedContracts.creact).toEqual({ total: 3100, defined: 2, missing: 1 })
    // mio: k4 → 450 (finale); k3 e k5 senza importi miei
    expect(d.closedContracts.mine).toEqual({ total: 450, defined: 1, missing: 2 })
  })

  it('mensile attivo: solo voci attive in corso oggi', () => {
    expect(d.monthlyActive.count).toBe(2) // m1, m4
    expect(d.monthlyActive.creact).toEqual({ total: 100, defined: 1, missing: 1 })
    expect(d.monthlyActive.mine).toEqual({ total: 50, defined: 2, missing: 0 })
  })

  it('stima 12 mesi = importo × scadenze', () => {
    // m1: 12 scadenze × 100; m3 parte a feb 2027: scadenze 15/02..15/11/2027 = 10 × 50; m4 mancante
    expect(d.annualEstimate.creact).toEqual({ total: 1700, defined: 2, missing: 1 })
    expect(d.annualEstimate.mine).toEqual({ total: 600, defined: 2, missing: 1 }) // m1 40×12 + m4 10×12; m3 senza importo mio
  })

  it('rinnovi prossimi 30 giorni', () => {
    expect(d.upcomingRenewals.map((r) => [r.item.id, r.date])).toEqual([
      ['m4', '2026-12-20'],
      ['m1', '2026-12-31'],
    ])
  })

  it('filtro periodo su data di accettazione dei contratti', () => {
    const ds = dataset()
    ds.contracts[0].accepted_on = '2025-03-01'
    const f = computeDashboard(ds, 'admin', TODAY, { from: '2026-01-01', to: '2026-12-31' })
    expect(f.activeContracts.count).toBe(1)
  })
})

describe('dashboard per Creact', () => {
  it('nessun importo personale, anche se presenti nel dataset', () => {
    const d = computeDashboard(dataset(), 'creact', TODAY)
    expect(d.openQuotes.mine).toBeNull()
    expect(d.activeContracts.mine).toBeNull()
    expect(d.closedContracts.mine).toBeNull()
    expect(d.monthlyActive.mine).toBeNull()
    expect(d.annualEstimate.mine).toBeNull()
    expect(d.upcomingRenewals.every((r) => r.mine === undefined)).toBe(true)
  })
})
