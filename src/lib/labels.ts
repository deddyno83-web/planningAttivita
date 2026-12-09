import type { ContractStatus, MonthlyStatus, QuoteStatus } from './types'

export const QUOTE_STATUS: Record<QuoteStatus, string> = {
  bozza: 'Bozza',
  inviato: 'Inviato',
  accettato: 'Accettato',
  rifiutato: 'Rifiutato',
  archiviato: 'Archiviato',
}

export const CONTRACT_STATUS: Record<ContractStatus, string> = {
  attivo: 'Attivo',
  chiuso: 'Chiuso',
}

export const MONTHLY_STATUS: Record<MonthlyStatus, string> = {
  attivo: 'Attivo',
  terminato: 'Terminato',
}

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'muted'

export const QUOTE_TONE: Record<QuoteStatus, Tone> = {
  bozza: 'neutral',
  inviato: 'info',
  accettato: 'success',
  rifiutato: 'danger',
  archiviato: 'muted',
}

export const CONTRACT_TONE: Record<ContractStatus, Tone> = {
  attivo: 'success',
  chiuso: 'neutral',
}

export const MONTHLY_TONE: Record<MonthlyStatus, Tone> = {
  attivo: 'success',
  terminato: 'muted',
}

/** Nomi leggibili dei campi, usati nella cronologia. */
export const FIELD_LABELS: Record<string, string> = {
  name: 'nome',
  contact_name: 'referente',
  email: 'email',
  phone: 'telefono',
  notes: 'note',
  client_id: 'cliente',
  title: 'titolo',
  description: 'descrizione',
  proposal: 'proposta',
  status: 'stato',
  amount_creact: 'importo Creact',
  amount_client: 'totale cliente',
  proposed_monthly_client: 'canone mensile cliente',
  agreed_client: 'totale concordato cliente',
  final_client: 'totale finale cliente',
  monthly_client: 'canone cliente',
  monthly_terms: 'condizioni mensili',
  proposed_monthly_creact: 'canone mensile proposto Creact',
  terms: 'condizioni',
  accepted_on: 'data accettazione',
  start_date: 'data inizio',
  end_date: 'data fine',
  agreed_creact: 'importo concordato Creact',
  final_creact: 'importo finale Creact',
  renewal_day: 'giorno di rinnovo',
  contract_id: 'contratto',
  agreed_mine: 'importo concordato mio',
  final_mine: 'importo finale mio',
  paid_mine: 'saldato a me',
  paid_mine_on: 'data saldo',
  monthly_mine: 'importo mensile mio',
  amount_mine: 'importo mio',
}

export const ENTITY_LABELS: Record<string, string> = {
  clients: 'Cliente',
  quotes: 'Preventivo',
  contracts: 'Contratto',
  monthly_items: 'Voce mensile',
}
