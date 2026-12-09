import type { ContractStatus, MonthlyStatus, QuoteStatus } from './types'

export const QUOTE_STATUS: Record<QuoteStatus, string> = {
  bozza: 'Bozza',
  inviato: 'Inviato',
  accettato: 'Accettato',
  rifiutato: 'Rifiutato',
  archiviato: 'Archiviato',
}

export const CONTRACT_STATUS: Record<ContractStatus, string> = {
  da_avviare: 'Da avviare',
  in_corso: 'In corso',
  sospeso: 'Sospeso',
  completato: 'Completato',
  annullato: 'Annullato',
}

export const MONTHLY_STATUS: Record<MonthlyStatus, string> = {
  pianificato: 'Pianificato',
  attivo: 'Attivo',
  sospeso: 'Sospeso',
  cessato: 'Cessato',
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
  da_avviare: 'info',
  in_corso: 'success',
  sospeso: 'warning',
  completato: 'neutral',
  annullato: 'muted',
}

export const MONTHLY_TONE: Record<MonthlyStatus, Tone> = {
  pianificato: 'info',
  attivo: 'success',
  sospeso: 'warning',
  cessato: 'muted',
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
}

export const ENTITY_LABELS: Record<string, string> = {
  clients: 'Cliente',
  quotes: 'Preventivo',
  contracts: 'Contratto',
  monthly_items: 'Voce mensile',
}
