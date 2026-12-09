import type { Cell, Row, SheetOptions } from 'write-excel-file/universal'
import { parseIso, type IsoDate } from './dates'
import { formatDate } from './format'
import { CONTRACT_STATUS, MONTHLY_STATUS, QUOTE_STATUS } from './labels'
import { computeDashboard, type Period } from './metrics'
import type { AmountSum } from './money'
import { nextRenewal } from './renewals'
import type { Dataset, Member, Owned, Role } from './types'

/*
 * Esportazione Excel (.xlsx reale).
 *
 * - Le colonne con importi personali sono marcate adminOnly e vengono incluse
 *   solo se il ruolo è "admin". Per Creact, inoltre, il Dataset non contiene
 *   mai importi personali (non vengono scaricati dal database).
 * - I testi inseriti dagli utenti sono scritti come celle di tipo TESTO: Excel
 *   non li interpreta come formule (nessuna cella formula viene generata).
 * - Importi in valuta EUR, date in formato gg/mm/aaaa, importi non definiti
 *   scritti come testo "Non definito" (diverso da 0).
 */

export type ColumnKind = 'text' | 'euro' | 'date' | 'int'
export type CellValue = string | number | null

export interface ExportColumn {
  header: string
  kind: ColumnKind
  width: number
  adminOnly?: boolean
}

export interface ExportSheet {
  name: string
  columns: ExportColumn[]
  rows: CellValue[][]
}

export interface ExportOptions {
  role: Role
  members: Member[]
  today: IsoDate
  period?: Period
  /** Descrizione dei filtri applicati, riportata nel riepilogo. */
  filterDescription?: string
  sheets?: Array<'clienti' | 'preventivi' | 'contratti' | 'mensili' | 'riepilogo'>
}

const EURO_FORMAT = '#,##0.00 [$€-410]'
const DATE_FORMAT = 'dd/mm/yyyy'

// Caratteri di controllo non ammessi in XML/Excel.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g

export function cleanText(value: string | null | undefined): string {
  if (value === null || value === undefined) return ''
  return value.replace(CONTROL_CHARS, '').slice(0, 32000)
}

function sheet(name: string, columns: ExportColumn[], rows: CellValue[][], role: Role): ExportSheet {
  const keep = columns.map((c) => role === 'admin' || !c.adminOnly)
  return {
    name,
    columns: columns.filter((_, i) => keep[i]),
    rows: rows.map((r) => r.filter((_, i) => keep[i])),
  }
}

export function buildExportSheets(ds: Dataset, opts: ExportOptions): ExportSheet[] {
  const { role } = opts
  const isAdmin = role === 'admin'
  const want = new Set(opts.sheets ?? ['clienti', 'preventivi', 'contratti', 'mensili', 'riepilogo'])
  const memberName = (id: string | null) => opts.members.find((m) => m.user_id === id)?.display_name ?? ''
  const clientName = (id: string) => ds.clients.find((c) => c.id === id)?.name ?? ''
  const contractById = new Map(ds.contracts.map((c) => [c.id, c]))
  const quoteById = new Map(ds.quotes.map((q) => [q.id, q]))
  // Per Creact non si leggono mai le mappe private, anche se fossero popolate.
  const qp = (id: string) => (isAdmin ? ds.quotePrivate.get(id) : undefined)
  const cp = (id: string) => (isAdmin ? ds.contractPrivate.get(id) : undefined)
  const mp = (id: string) => (isAdmin ? ds.monthlyPrivate.get(id) : undefined)
  const partnerName = (r: Owned) => {
    const ids = [r.partner_id, ...(r.extra_partner_ids ?? [])].filter((x): x is string => !!x)
    return ids.length ? ids.map((id) => ds.partners.find((p) => p.id === id)?.name ?? '').join(', ') : 'Solo mio'
  }

  const out: ExportSheet[] = []

  if (want.has('clienti')) {
    out.push(
      sheet(
        'Clienti',
        [
          { header: 'Nome / ragione sociale', kind: 'text', width: 32 },
          { header: 'Referente', kind: 'text', width: 22 },
          { header: 'Email', kind: 'text', width: 28 },
          { header: 'Telefono', kind: 'text', width: 16 },
          { header: 'Note', kind: 'text', width: 40 },
          { header: 'Ultima modifica', kind: 'date', width: 14 },
        ],
        ds.clients.map((c) => [c.name, c.contact_name, c.email, c.phone, c.notes, c.updated_at]),
        role,
      ),
    )
  }

  if (want.has('preventivi')) {
    out.push(
      sheet(
        'Preventivi',
        [
          { header: 'Codice', kind: 'text', width: 15 },
          { header: 'Cliente', kind: 'text', width: 28 },
          { header: 'Titolo', kind: 'text', width: 32 },
          { header: 'Condiviso con', kind: 'text', width: 16, adminOnly: true },
          { header: 'Stato', kind: 'text', width: 12 },
          { header: 'Data creazione', kind: 'date', width: 14 },
          { header: 'Totale cliente', kind: 'euro', width: 16 },
          { header: 'Importo preventivato Creact', kind: 'euro', width: 18 },
          { header: 'Importo preventivato mio', kind: 'euro', width: 18, adminOnly: true },
          { header: 'Canone mensile proposto Creact', kind: 'euro', width: 18 },
          { header: 'Canone mensile proposto mio', kind: 'euro', width: 18, adminOnly: true },
          { header: 'Condizioni mensili proposte', kind: 'text', width: 36 },
          { header: 'Descrizione', kind: 'text', width: 40 },
          { header: 'Proposta progettuale', kind: 'text', width: 40 },
          { header: 'Contratto collegato', kind: 'text', width: 15 },
          { header: 'Ultima modifica', kind: 'date', width: 14 },
          { header: 'Modificato da', kind: 'text', width: 16 },
        ],
        ds.quotes.map((q) => [
          q.code,
          clientName(q.client_id),
          q.title,
          partnerName(q),
          QUOTE_STATUS[q.status],
          q.created_at,
          q.amount_client,
          q.amount_creact,
          qp(q.id)?.amount_mine ?? null,
          q.proposed_monthly_creact,
          qp(q.id)?.proposed_monthly_mine ?? null,
          q.monthly_terms,
          q.description,
          q.proposal,
          ds.contracts.find((c) => c.quote_id === q.id)?.code ?? '',
          q.updated_at,
          memberName(q.updated_by),
        ]),
        role,
      ),
    )
  }

  if (want.has('contratti')) {
    out.push(
      sheet(
        'Contratti e sviluppi',
        [
          { header: 'Codice', kind: 'text', width: 15 },
          { header: 'Cliente', kind: 'text', width: 28 },
          { header: 'Preventivo di origine', kind: 'text', width: 15 },
          { header: 'Titolo', kind: 'text', width: 32 },
          { header: 'Condiviso con', kind: 'text', width: 16, adminOnly: true },
          { header: 'Stato', kind: 'text', width: 12 },
          { header: 'Data accettazione', kind: 'date', width: 14 },
          { header: 'Data inizio', kind: 'date', width: 12 },
          { header: 'Data fine', kind: 'date', width: 12 },
          { header: 'Totale concordato cliente', kind: 'euro', width: 18 },
          { header: 'Totale finale cliente', kind: 'euro', width: 16 },
          { header: 'Importo concordato Creact', kind: 'euro', width: 18 },
          { header: 'Importo finale Creact', kind: 'euro', width: 18 },
          { header: 'Importo concordato mio', kind: 'euro', width: 18, adminOnly: true },
          { header: 'Importo finale mio', kind: 'euro', width: 18, adminOnly: true },
          { header: 'Saldato a me', kind: 'text', width: 12, adminOnly: true },
          { header: 'Data saldo', kind: 'date', width: 12, adminOnly: true },
          { header: 'Condizioni', kind: 'text', width: 40 },
          { header: 'Ultima modifica', kind: 'date', width: 14 },
        ],
        ds.contracts.map((c) => [
          c.code,
          clientName(c.client_id),
          c.quote_id ? (quoteById.get(c.quote_id)?.code ?? '') : '',
          c.title,
          partnerName(c),
          CONTRACT_STATUS[c.status],
          c.accepted_on,
          c.start_date,
          c.end_date,
          c.agreed_client,
          c.final_client,
          c.agreed_creact,
          c.final_creact,
          cp(c.id)?.agreed_mine ?? null,
          cp(c.id)?.final_mine ?? null,
          cp(c.id) ? (cp(c.id)!.paid_mine ? 'Sì' : 'No') : null,
          cp(c.id)?.paid_mine_on ?? null,
          c.terms,
          c.updated_at,
        ]),
        role,
      ),
    )
  }

  if (want.has('mensili')) {
    out.push(
      sheet(
        'Costi mensili',
        [
          { header: 'Cliente', kind: 'text', width: 28 },
          { header: 'Contratto', kind: 'text', width: 15 },
          { header: 'Servizio', kind: 'text', width: 32 },
          { header: 'Stato', kind: 'text', width: 12 },
          { header: 'Data inizio', kind: 'date', width: 12 },
          { header: 'Giorno rinnovo', kind: 'int', width: 10 },
          { header: 'Prossima scadenza', kind: 'date', width: 14 },
          { header: 'Data fine', kind: 'date', width: 12 },
          { header: 'Canone mensile cliente', kind: 'euro', width: 16 },
          { header: 'Importo mensile Creact', kind: 'euro', width: 18 },
          { header: 'Importo mensile mio', kind: 'euro', width: 18, adminOnly: true },
          { header: 'Note', kind: 'text', width: 36 },
        ],
        ds.monthly.map((m) => {
          const c = contractById.get(m.contract_id)
          return [
            c ? clientName(c.client_id) : '',
            c?.code ?? '',
            m.description,
            MONTHLY_STATUS[m.status],
            m.start_date,
            m.renewal_day,
            m.status === 'terminato' ? null : nextRenewal(m, opts.today),
            m.end_date,
            m.monthly_client,
            m.amount_creact,
            mp(m.id)?.monthly_mine ?? null,
            m.notes,
          ]
        }),
        role,
      ),
    )
  }

  if (want.has('riepilogo') && isAdmin) {
    const d = computeDashboard(ds, role, opts.today, opts.period)
    const line = (label: string, count: number, creact: AmountSum, mine: AmountSum | null, note: string): CellValue[] => [
      label,
      count,
      creact.total,
      creact.missing,
      mine?.total ?? null,
      mine?.missing ?? null,
      note,
    ]
    out.push({
      name: 'Riepilogo economico',
      columns: [
        { header: 'Indicatore', kind: 'text', width: 36 },
        { header: 'Numero record', kind: 'int', width: 12 },
        { header: 'Totale Creact', kind: 'euro', width: 16 },
        { header: 'Importi Creact non definiti', kind: 'int', width: 14 },
        { header: 'Totale mio', kind: 'euro', width: 16 },
        { header: 'Importi miei non definiti', kind: 'int', width: 14 },
        { header: 'Come è calcolato', kind: 'text', width: 70 },
      ],
      rows: [
        line(
          'Preventivi aperti (valore preventivato)',
          d.openQuotes.count,
          d.openQuotes.creact,
          d.openQuotes.mine,
          'Stato Bozza o Inviato; periodo sulla data di creazione. I preventivi accettati non sono inclusi.',
        ),
        line(
          'Contratti attivi (valore concordato)',
          d.activeContracts.count,
          d.activeContracts.creact,
          d.activeContracts.mine,
          'Stato Attivo; periodo sulla data di accettazione.',
        ),
        line(
          'Contratti chiusi (valore)',
          d.closedContracts.count,
          d.closedContracts.creact,
          d.closedContracts.mine,
          'Stato Chiuso; importo finale se indicato, altrimenti concordato.',
        ),
        line(
          'Totale mensile attivo (al giorno)',
          d.monthlyActive.count,
          d.monthlyActive.creact,
          d.monthlyActive.mine,
          'Voci Attive con inizio ≤ oggi e fine assente o ≥ oggi. Importo ricorrente mensile.',
        ),
        line(
          'Stima prossimi 12 mesi (voci mensili)',
          d.annualEstimate.count,
          d.annualEstimate.creact,
          d.annualEstimate.mine,
          'STIMA: importo mensile × scadenze nei prossimi 12 mesi. Non è denaro incassato.',
        ),
        ['', null, null, null, null, null, ''],
        ['Data di riferimento', null, null, null, null, null, formatDate(opts.today)],
        ['Filtri applicati', null, null, null, null, null, opts.filterDescription ?? 'Nessuno'],
        [
          'Avvertenza',
          null,
          null,
          null,
          null,
          null,
          'Importi una tantum e mensili sono indicatori separati e non vanno sommati. Nessun valore rappresenta utile, margine o incassato.',
        ],
      ],
    })
  }

  return out
}

function isoToDate(value: string): Date {
  // Date ISO (aaaa-mm-gg) o timestamp → data "di calendario" in UTC per Excel.
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value
    : new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(value))
  const { y, m, d } = parseIso(iso)
  return new Date(Date.UTC(y, m - 1, d))
}

function toCell(value: CellValue, kind: ColumnKind): Cell {
  if (kind === 'euro') {
    if (value === null || value === '') return { value: 'Non definito', type: String, textColor: '#6b7280' }
    return { value: Number(value), type: Number, format: EURO_FORMAT }
  }
  if (kind === 'date') {
    if (value === null || value === '') return null
    return { value: isoToDate(String(value)), type: Date, format: DATE_FORMAT }
  }
  if (kind === 'int') {
    if (value === null || value === '') return null
    return { value: Number(value), type: Number }
  }
  // Testo: sempre cella stringa (mai formula).
  return { value: cleanText(value === null ? '' : String(value)), type: String, wrap: false }
}

/** Converte i fogli nel formato della libreria write-excel-file. */
export function toWorkbook(sheets: ExportSheet[]): Array<SheetOptions<never> & { data: Row[] }> {
  return sheets.map((s) => ({
    sheet: s.name.slice(0, 31),
    stickyRowsCount: 1,
    columns: s.columns.map((c) => ({ width: c.width })),
    data: [
      s.columns.map((c) => ({ value: c.header, type: String, fontWeight: 'bold', backgroundColor: '#e2e8f0' }) as Cell),
      ...s.rows.map((r) => r.map((v, i) => toCell(v, s.columns[i].kind))),
    ],
  }))
}

export function exportFileName(prefix: string, today: IsoDate): string {
  return `${prefix}-${today}.xlsx`
}
