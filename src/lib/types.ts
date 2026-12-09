// Tipi del dominio, allineati allo schema in supabase/migrations.
// Gli importi sono "number | null": null significa NON DEFINITO (≠ 0).

export type Role = 'admin' | 'creact'

export type QuoteStatus = 'bozza' | 'inviato' | 'accettato' | 'rifiutato' | 'archiviato'
export type ContractStatus = 'attivo' | 'chiuso'
export type MonthlyStatus = 'attivo' | 'terminato'

export type Amount = number | null

interface Audited {
  version: number
  created_at: string
  created_by: string | null
  updated_at: string
  updated_by: string | null
}

/** Collaboratore con cui lavoro (es. Creact). */
export interface Partner {
  id: string
  name: string
  is_default: boolean
}

/**
 * partner_id: collaboratore principale (null e nessun aggiuntivo = "solo mio").
 * extra_partner_ids: altri collaboratori con cui il record è condiviso
 * (caricati solo per l'admin; non è una colonna della tabella).
 */
export type Owned = { partner_id: string | null; extra_partner_ids?: string[] }

export interface Client extends Audited, Owned {
  id: string
  name: string
  contact_name: string | null
  email: string | null
  phone: string | null
  notes: string | null
}

export interface Quote extends Audited, Owned {
  id: string
  code: string
  client_id: string
  title: string
  description: string | null
  proposal: string | null
  status: QuoteStatus
  /** Totale chiesto al cliente (in comune con i collaboratori). */
  amount_client: Amount
  amount_creact: Amount
  monthly_terms: string | null
  proposed_monthly_creact: Amount
  proposed_monthly_client: Amount
}

export interface QuotePrivate {
  quote_id: string
  amount_mine: Amount
  proposed_monthly_mine: Amount
  version: number
  updated_at: string
}

export interface Contract extends Audited, Owned {
  id: string
  code: string
  client_id: string
  quote_id: string | null
  title: string
  description: string | null
  terms: string | null
  accepted_on: string | null
  start_date: string | null
  end_date: string | null
  status: ContractStatus
  agreed_creact: Amount
  final_creact: Amount
  agreed_client: Amount
  final_client: Amount
}

export interface ContractPrivate {
  contract_id: string
  agreed_mine: Amount
  final_mine: Amount
  /** Saldato a me da Creact (solo admin). */
  paid_mine: boolean
  paid_mine_on: string | null
  version: number
  updated_at: string
}

export interface MonthlyItem extends Audited {
  id: string
  contract_id: string
  description: string
  start_date: string
  renewal_day: number
  end_date: string | null
  monthly_client: Amount
  amount_creact: Amount
  status: MonthlyStatus
  notes: string | null
}

export interface MonthlyPrivate {
  item_id: string
  monthly_mine: Amount
  version: number
  updated_at: string
}

/** Rata mensile che Creact mi ha saldato (solo admin). */
export interface MonthlyPayment {
  item_id: string
  due_date: string
  paid_on: string
  /** La mia quota al momento del saldo. */
  amount_mine: Amount
}

export interface Note {
  id: string
  quote_id: string | null
  contract_id: string | null
  author_id: string
  body: string
  edited: boolean
  version: number
  created_at: string
  updated_at: string
}

export interface Attachment {
  id: string
  quote_id: string | null
  contract_id: string | null
  storage_path: string
  file_name: string
  mime_type: string
  size_bytes: number
  uploaded_by: string
  created_at: string
}

export interface ActivityEntry {
  id: number
  entity_type: string
  entity_id: string
  action: string
  changed_fields: string[]
  actor_id: string | null
  created_at: string
}

export interface Member {
  user_id: string
  display_name: string
  role: Role
  partner_id: string | null
}

/** Utente autorizzato (gestione admin). */
export interface AppUser {
  email: string
  display_name: string
  role: Role
  partner_id: string | null
  created_at: string
  last_sign_in_at: string | null
}

/** Tutti i dati caricati. I campi *_private sono vuoti per Creact (mai scaricati). */
export interface Dataset {
  /** Collaboratori visibili: tutti per l'admin, il proprio per gli altri. */
  partners: Partner[]
  clients: Client[]
  quotes: Quote[]
  contracts: Contract[]
  monthly: MonthlyItem[]
  quotePrivate: Map<string, QuotePrivate>
  contractPrivate: Map<string, ContractPrivate>
  monthlyPrivate: Map<string, MonthlyPrivate>
  /** Rate saldate per voce mensile (solo admin). */
  monthlyPayments: Map<string, MonthlyPayment[]>
}

export type ParentRef = { kind: 'quote'; id: string } | { kind: 'contract'; id: string }
