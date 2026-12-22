import { INVOICE_PAID_PREFIX } from './ledger'
import { supabase } from './supabase'
import { ConflictError } from './errors'
import { toNumberOrNull } from './money'
import type {
  ActivityEntry,
  AppUser,
  Attachment,
  Client,
  Contract,
  ContractPrivate,
  Dataset,
  Member,
  MonthlyItem,
  MonthlyPayment,
  MonthlyPrivate,
  Note,
  ParentRef,
  Partner,
  Quote,
  QuotePrivate,
  Role,
} from './types'

/* ------------------------------------------------------------------ */
/* Lettura                                                             */
/* ------------------------------------------------------------------ */

function must<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error
  return res.data as T
}

const AMOUNT_FIELDS = [
  'amount_creact',
  'proposed_monthly_creact',
  'agreed_creact',
  'final_creact',
  'amount_mine',
  'proposed_monthly_mine',
  'agreed_mine',
  'final_mine',
  'monthly_mine',
  'amount_client',
  'proposed_monthly_client',
  'agreed_client',
  'final_client',
  'monthly_client',
]

/** PostgREST restituisce i numeric come numeri o stringhe: normalizza. */
function normalize<T>(row: T): T {
  const r = row as Record<string, unknown>
  for (const f of AMOUNT_FIELDS) if (f in r) r[f] = toNumberOrNull(r[f])
  return row
}

/**
 * Carica tutti i dati visibili. Le tabelle con importi personali vengono
 * interrogate SOLO dall'amministratore: per Creact non parte alcuna richiesta
 * (e il database comunque le negherebbe).
 */
export async function loadDataset(role: Role): Promise<Dataset> {
  const [partners, clients, quotes, contracts, monthly] = await Promise.all([
    supabase.from('partners').select('id, name, is_default').order('name'),
    supabase.from('clients').select('*').order('name'),
    supabase.from('quotes').select('*').order('created_at', { ascending: false }),
    supabase.from('contracts').select('*').order('created_at', { ascending: false }),
    supabase.from('monthly_items').select('*').order('start_date'),
  ])
  const ds: Dataset = {
    partners: must(partners) as Partner[],
    clients: must(clients) as Client[],
    quotes: (must(quotes) as Quote[]).map(normalize),
    contracts: (must(contracts) as Contract[]).map(normalize),
    monthly: (must(monthly) as MonthlyItem[]).map(normalize),
    quotePrivate: new Map(),
    contractPrivate: new Map(),
    monthlyPrivate: new Map(),
    monthlyPayments: new Map(),
  }
  if (role === 'admin') {
    const [qp, cp, mp, pay] = await Promise.all([
      supabase.from('quote_private').select('*'),
      supabase.from('contract_private').select('*'),
      supabase.from('monthly_private').select('*'),
      supabase.from('monthly_payments').select('*').order('due_date'),
    ])
    const [xc, xq, xk] = await Promise.all([
      supabase.from('client_partners').select('client_id, partner_id'),
      supabase.from('quote_partners').select('quote_id, partner_id'),
      supabase.from('contract_partners').select('contract_id, partner_id'),
    ])
    const attach = (rows: Array<{ id: string; extra_partner_ids?: string[] }>, links: Array<Record<string, string>>, key: string) => {
      const m = new Map<string, string[]>()
      for (const l of links) m.set(l[key], [...(m.get(l[key]) ?? []), l.partner_id])
      for (const r of rows) r.extra_partner_ids = m.get(r.id) ?? []
    }
    attach(ds.clients, must(xc) as Array<Record<string, string>>, 'client_id')
    attach(ds.quotes, must(xq) as Array<Record<string, string>>, 'quote_id')
    attach(ds.contracts, must(xk) as Array<Record<string, string>>, 'contract_id')
    for (const r of must(qp) as QuotePrivate[]) ds.quotePrivate.set(r.quote_id, normalize(r))
    for (const r of must(cp) as ContractPrivate[]) ds.contractPrivate.set(r.contract_id, normalize(r))
    for (const r of must(mp) as MonthlyPrivate[]) ds.monthlyPrivate.set(r.item_id, normalize(r))
    for (const r of must(pay) as MonthlyPayment[]) {
      const list = ds.monthlyPayments.get(r.item_id) ?? []
      list.push(normalize(r))
      ds.monthlyPayments.set(r.item_id, list)
    }
  }
  return ds
}

export async function fetchRole(): Promise<Role | null> {
  const { data, error } = await supabase.rpc('my_role')
  if (error) throw error
  return (data as Role | null) ?? null
}

export async function fetchMembers(): Promise<Member[]> {
  const { data, error } = await supabase.rpc('list_members')
  if (error) throw error
  return (data ?? []) as Member[]
}

/* ------------------------------------------------------------------ */
/* Scrittura con controllo di concorrenza                              */
/* ------------------------------------------------------------------ */

type SharedTable = 'clients' | 'quotes' | 'contracts' | 'monthly_items'

/** Inserisce un record e restituisce l'id. */
export async function insertRow(table: SharedTable, values: Record<string, unknown>): Promise<string> {
  const { data, error } = await supabase.from(table).insert(values).select('id').single()
  if (error) throw error
  return (data as { id: string }).id
}

/**
 * Aggiorna solo se la versione è ancora quella caricata. Se nel frattempo un
 * altro utente ha salvato, nessuna riga viene modificata → ConflictError.
 */
export async function updateRow(
  table: SharedTable,
  id: string,
  version: number,
  values: Record<string, unknown>,
): Promise<void> {
  const { data, error } = await supabase.from(table).update(values).eq('id', id).eq('version', version).select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new ConflictError()
}

export async function deleteRow(table: SharedTable, id: string): Promise<void> {
  const { data, error } = await supabase.from(table).delete().eq('id', id).select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('Eliminazione non consentita o elemento già rimosso.')
}

type PrivateTable = 'quote_private' | 'contract_private' | 'monthly_private'
const PRIVATE_KEY: Record<PrivateTable, string> = {
  quote_private: 'quote_id',
  contract_private: 'contract_id',
  monthly_private: 'item_id',
}

/** Solo amministratore: aggiorna gli importi personali (riga creata dal DB). */
export async function updatePrivate(
  table: PrivateTable,
  parentId: string,
  version: number | undefined,
  values: Record<string, number | string | boolean | null>,
): Promise<void> {
  let q = supabase.from(table).update(values).eq(PRIVATE_KEY[table], parentId)
  if (version !== undefined) q = q.eq('version', version)
  const { data, error } = await q.select(PRIVATE_KEY[table])
  if (error) throw error
  if (!data || data.length === 0) throw new ConflictError()
}

export async function convertQuote(quoteId: string): Promise<string> {
  const { data, error } = await supabase.rpc('convert_quote_to_contract', { p_quote_id: quoteId })
  if (error) throw error
  return data as string
}

export async function duplicateQuote(quoteId: string): Promise<string> {
  const { data, error } = await supabase.rpc('duplicate_quote', { p_quote_id: quoteId })
  if (error) throw error
  return data as string
}

/* ------------------------------------------------------------------ */
/* Note                                                                */
/* ------------------------------------------------------------------ */

function parentColumn(p: ParentRef) {
  return p.kind === 'quote' ? 'quote_id' : 'contract_id'
}

export async function listNotes(p: ParentRef): Promise<Note[]> {
  const { data, error } = await supabase
    .from('notes')
    .select('*')
    .eq(parentColumn(p), p.id)
    .order('created_at', { ascending: true })
  if (error) throw error
  return data as Note[]
}

export async function addNote(p: ParentRef, body: string): Promise<void> {
  const { error } = await supabase.from('notes').insert({ [parentColumn(p)]: p.id, body })
  if (error) throw error
}

export async function updateNote(note: Note, body: string): Promise<void> {
  const { data, error } = await supabase
    .from('notes')
    .update({ body })
    .eq('id', note.id)
    .eq('version', note.version)
    .select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new ConflictError()
}

export async function deleteNote(note: Note): Promise<void> {
  const { error } = await supabase.from('notes').delete().eq('id', note.id)
  if (error) throw error
}

/* ------------------------------------------------------------------ */
/* Allegati (bucket privato "allegati")                                */
/* ------------------------------------------------------------------ */

export const BUCKET = 'allegati'
export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const ALLOWED_TYPES: Record<string, string> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'image/gif': 'GIF',
  'application/msword': 'Word',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word',
  'application/vnd.ms-excel': 'Excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Excel',
  'application/vnd.ms-powerpoint': 'PowerPoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'PowerPoint',
  'application/vnd.oasis.opendocument.text': 'ODT',
  'application/vnd.oasis.opendocument.spreadsheet': 'ODS',
  'text/plain': 'Testo',
}
export const ACCEPT_ATTR =
  '.pdf,.jpg,.jpeg,.png,.webp,.gif,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.txt,' +
  Object.keys(ALLOWED_TYPES).join(',')

/** Verifica lato client (il bucket applica comunque gli stessi limiti). */
export function validateFile(file: File): string | null {
  if (file.size === 0) return `"${file.name}" è vuoto.`
  if (file.size > MAX_FILE_BYTES) return `"${file.name}" supera il limite di 10 MB.`
  if (!ALLOWED_TYPES[file.type]) {
    return `"${file.name}": tipo non ammesso. Sono accettati PDF, immagini e documenti Office/OpenDocument.`
  }
  return null
}

function safeFileName(name: string): string {
  const cleaned = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .slice(-120)
  return cleaned || 'file'
}

export async function listAttachments(p: ParentRef): Promise<Attachment[]> {
  const { data, error } = await supabase
    .from('attachments')
    .select('*')
    .eq(parentColumn(p), p.id)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data as Attachment[]
}

export async function uploadAttachment(p: ParentRef, file: File): Promise<void> {
  const problem = validateFile(file)
  if (problem) throw new Error(problem)
  const path = `${p.kind}/${p.id}/${crypto.randomUUID()}-${safeFileName(file.name)}`
  const up = await supabase.storage.from(BUCKET).upload(path, file, {
    contentType: file.type,
    upsert: false,
    cacheControl: '0',
  })
  if (up.error) throw up.error
  const { error } = await supabase.from('attachments').insert({
    [parentColumn(p)]: p.id,
    storage_path: path,
    file_name: file.name.slice(0, 255),
    mime_type: file.type,
    size_bytes: file.size,
  })
  if (error) {
    // annulla il caricamento per non lasciare file orfani
    await supabase.storage.from(BUCKET).remove([path])
    throw error
  }
}

/** URL firmato valido 60 secondi: nessun link pubblico permanente. */
export async function attachmentUrl(a: Attachment, download = true): Promise<string> {
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(a.storage_path, 60, download ? { download: a.file_name } : undefined)
  if (error) throw error
  return data.signedUrl
}

export async function removeAttachment(a: Attachment): Promise<void> {
  // Prima la riga (verifica dei permessi), poi il file.
  const { data, error } = await supabase.from('attachments').delete().eq('id', a.id).select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('Non puoi rimuovere questo allegato.')
  const rm = await supabase.storage.from(BUCKET).remove([a.storage_path])
  if (rm.error) throw rm.error
}

/* ------------------------------------------------------------------ */
/* Cronologia                                                          */
/* ------------------------------------------------------------------ */

export async function listActivity(entityType: SharedTable, id: string): Promise<ActivityEntry[]> {
  const { data, error } = await supabase
    .from('activity_log')
    .select('*')
    .eq('entity_type', entityType)
    .eq('entity_id', id)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) throw error
  return data as ActivityEntry[]
}

/**
 * Solo admin: elimina preventivo o contratto e poi i relativi file nello
 * storage (le righe di note e allegati sono rimosse in cascata dal database).
 */
/** Segna una rata mensile come saldata a me (solo admin; il database lo impone). */
export async function markInstallmentPaid(itemId: string, dueDate: string, paidOn: string, amountMine: number | null): Promise<void> {
  const { error } = await supabase
    .from('monthly_payments')
    .upsert({ item_id: itemId, due_date: dueDate, paid_on: paidOn, amount_mine: amountMine })
  if (error) throw error
}

export async function unmarkInstallmentPaid(itemId: string, dueDate: string): Promise<void> {
  const { error } = await supabase.from('monthly_payments').delete().eq('item_id', itemId).eq('due_date', dueDate)
  if (error) throw error
}

/**
 * Eliminazione completa (solo admin): l'elemento e tutto ciò che dipende da lui,
 * in una transazione nel database; poi i file degli allegati dallo storage.
 */
export async function adminDelete(kind: 'monthly' | 'contract' | 'quote' | 'client', id: string, withContract = false): Promise<void> {
  const { data, error } = await supabase.rpc('admin_delete', { p_kind: kind, p_id: id, p_with_contract: withContract })
  if (error) throw error
  const paths = (data as string[] | null) ?? []
  if (paths.length > 0) {
    const rm = await supabase.storage.from(BUCKET).remove(paths)
    if (rm.error) throw new Error('Eliminato, ma alcuni file non sono stati rimossi dallo storage.')
  }
}

export async function deleteWithAttachments(p: ParentRef): Promise<void> {
  const files = await listAttachments(p)
  await deleteRow(p.kind === 'quote' ? 'quotes' : 'contracts', p.id)
  if (files.length > 0) {
    const rm = await supabase.storage.from(BUCKET).remove(files.map((f) => f.storage_path))
    if (rm.error) throw new Error('Record eliminato, ma alcuni file non sono stati rimossi dallo storage.')
  }
}

/* ------------------------------------------------------------------ */
/* Impostazioni riservate all'amministratore                           */
/* ------------------------------------------------------------------ */

export async function getAdminSetting(key: string): Promise<string | null> {
  const { data, error } = await supabase.from('admin_settings').select('value').eq('key', key).maybeSingle()
  if (error) throw error
  return (data as { value: string | null } | null)?.value ?? null
}

export async function setAdminSetting(key: string, value: string): Promise<void> {
  const { error } = await supabase.from('admin_settings').upsert({ key, value, updated_at: new Date().toISOString() })
  if (error) throw error
}

/** Promemoria "fattura saldata" di Conti con Creact: una riga per fattura saldata. */
export async function fetchPaidInvoices(): Promise<Set<string>> {
  const { data, error } = await supabase.from('admin_settings').select('key').like('key', `${INVOICE_PAID_PREFIX}%`)
  if (error) throw error
  return new Set((data as { key: string }[]).map((r) => r.key))
}

export async function setInvoicePaid(key: string, paid: boolean): Promise<void> {
  if (paid) return setAdminSetting(key, 'saldata')
  const { error } = await supabase.from('admin_settings').delete().eq('key', key)
  if (error) throw error
}

/* ------------------------------------------------------------------ */
/* Collaboratori e utenti (solo admin)                                 */
/* ------------------------------------------------------------------ */

export async function adminListUsers(): Promise<AppUser[]> {
  const { data, error } = await supabase.rpc('admin_list_users')
  if (error) throw error
  return (data ?? []) as AppUser[]
}

export async function adminSaveUser(email: string, displayName: string, partnerId: string): Promise<void> {
  const { error } = await supabase.rpc('admin_save_user', {
    p_email: email,
    p_display_name: displayName,
    p_partner_id: partnerId,
  })
  if (error) throw error
}

export async function adminRemoveUser(email: string): Promise<void> {
  const { error } = await supabase.rpc('admin_remove_user', { p_email: email })
  if (error) throw error
}

export async function adminSavePartner(id: string | null, name: string): Promise<string> {
  const { data, error } = await supabase.rpc('admin_save_partner', { p_id: id, p_name: name })
  if (error) throw error
  return data as string
}

export async function adminDeletePartner(id: string): Promise<void> {
  const { error } = await supabase.rpc('admin_delete_partner', { p_id: id })
  if (error) throw error
}

export async function adminSetExtraPartners(kind: 'client' | 'quote' | 'contract', id: string, partnerIds: string[]): Promise<void> {
  const { error } = await supabase.rpc('admin_set_extra_partners', { p_kind: kind, p_id: id, p_partner_ids: partnerIds })
  if (error) throw error
}
