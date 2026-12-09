import type { Client, Contract, Dataset, MonthlyItem, Quote } from './types'

const audit = {
  version: 1,
  created_at: '2026-06-01T10:00:00Z',
  created_by: null,
  updated_at: '2026-06-01T10:00:00Z',
  updated_by: null,
}

export function client(id: string, name = `Cliente ${id}`): Client {
  return { ...audit, id, name, partner_id: 'p1', contact_name: null, email: null, phone: null, notes: null }
}

export function quote(id: string, p: Partial<Quote> = {}): Quote {
  return {
    ...audit,
    id,
    code: `PRV-2026-${id}`,
    partner_id: 'p1',
    client_id: 'c1',
    title: `Preventivo ${id}`,
    description: null,
    proposal: null,
    status: 'bozza',
    amount_creact: null,
    amount_client: null,
    monthly_terms: null,
    proposed_monthly_creact: null,
    proposed_monthly_client: null,
    ...p,
  }
}

export function contract(id: string, p: Partial<Contract> = {}): Contract {
  return {
    ...audit,
    id,
    code: `CTR-2026-${id}`,
    partner_id: 'p1',
    client_id: 'c1',
    quote_id: null,
    title: `Contratto ${id}`,
    description: null,
    terms: null,
    accepted_on: '2026-06-01',
    start_date: null,
    end_date: null,
    status: 'attivo',
    agreed_creact: null,
    final_creact: null,
    agreed_client: null,
    final_client: null,
    ...p,
  }
}

export function monthly(id: string, p: Partial<MonthlyItem> = {}): MonthlyItem {
  return {
    ...audit,
    id,
    contract_id: 'k1',
    description: `Servizio ${id}`,
    start_date: '2026-01-01',
    renewal_day: 1,
    end_date: null,
    monthly_client: null,
    amount_creact: null,
    status: 'attivo',
    notes: null,
    ...p,
  }
}

export function emptyDataset(): Dataset {
  return {
    partners: [{ id: 'p1', name: 'Creact', is_default: true }],
    clients: [],
    quotes: [],
    contracts: [],
    monthly: [],
    quotePrivate: new Map(),
    contractPrivate: new Map(),
    monthlyPrivate: new Map(),
    monthlyPayments: new Map(),
  }
}
