/*
 * CONTI CON CREACT (foglio Google dell'amministratore, scheda "2026")
 *
 * Il foglio ha blocchi affiancati, riconosciuti dall'intestazione in riga 1
 * (non dalla posizione, così spostare o aggiungere colonne non rompe nulla):
 *
 *   DATA | COSTO | Descrizione   → fatture: soldi da avere            (+)
 *   <Nome> | COSTO               → voce mensile o extra:
 *                                    − se il nome contiene "macchina"
 *                                      (o una parola in `subtractWords`),
 *                                    + altrimenti (in aggiunta all'avere)
 *   SALDATO | Data | Descrizione → già saldato, in sottrazione        (−)
 *
 * Da avere = somma con segno di tutti i blocchi.
 * I nomi delle voci si leggono dal foglio: nel codice non ci sono dati personali.
 * Le righe con "ANNO …" nell'etichetta (es. "ANNO 2025", "ANNO PRECEDENTE")
 * sono il riporto dell'anno precedente: contano nel totale e sono mostrate a parte.
 * Le righe di riepilogo del foglio (TOTALE, DIFFERENZA) non sono movimenti e sono escluse;
 * il valore DIFFERENZA del foglio è riportato a parte come controllo.
 * Le righe senza importo sono ignorate; un importo scritto ma non leggibile
 * viene segnalato come "non letto" (mai contato come zero).
 */

export type Cell = string | number | boolean | null | undefined
export type LedgerBlockType = 'fatture' | 'voce' | 'saldato'

export interface LedgerEntry {
  /** Riga del foglio (1 = intestazione). */
  row: number
  date: string | null
  label: string
  amount: number
  carryover: boolean
}

export interface LedgerGroup {
  key: string
  type: LedgerBlockType
  label: string
  sign: 1 | -1
  hint: string
  hasDates: boolean
  entries: LedgerEntry[]
  carryover: number
  current: number
  total: number
  /** Righe con un importo scritto ma non leggibile. */
  skipped: number[]
  /** Colonne del blocco (indice da 0). */
  cols: { date: number | null; amount: number; label: number }
}

export interface Ledger {
  groups: LedgerGroup[]
  /** Da avere = somma con segno di tutti i gruppi. */
  balance: number
  /** Blocchi obbligatori non trovati nell'intestazione. */
  missing: string[]
  /** Valore della riga "DIFFERENZA" del foglio, se c'è (per confronto). */
  sheetBalance: number | null
  /** Prima riga (da 1) con una cella "TOTALE": le righe nuove vanno sopra. */
  summaryRow: number | null
}

export const DEFAULT_SUBTRACT_WORDS = ['macchina']

const norm = (v: Cell) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')

const isBlank = (v: Cell) => v === null || v === undefined || String(v).trim() === ''

const cents = (n: number) => Math.round(n * 100)

// solo celle che contengono esattamente la parola: "differenza fattura …" è un movimento vero
const SUMMARY_ROW = /^(totale|totali|differenza)$/

/** Accetta numeri e testi come "1.234,50 €" o "€ 50". */
export function parseCellAmount(v: Cell): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string') return null
  let s = v.replace(/[€\s ]/g, '')
  if (s === '' || s === '-') return null
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null
  return Number(s)
}

function cellText(v: Cell): string {
  if (isBlank(v)) return ''
  return String(v).trim()
}

function titleCase(s: string): string {
  const t = s.trim()
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase()
}

interface Layout {
  key: string
  type: LedgerBlockType
  label: string
  sign: 1 | -1
  amountCol: number
  labelCol: number
  dateCol: number | null
}

function findLayouts(header: Cell[], subtractWords: string[]): Layout[] {
  const h = header.map(norm)
  const at = (i: number) => h[i] ?? ''
  const out: Layout[] = []
  for (let i = 0; i < h.length; i++) {
    const v = at(i)
    if (!v) continue
    if (v === 'data' && at(i + 1) === 'costo' && at(i + 2).startsWith('descrizione') && !out.some((l) => l.type === 'fatture')) {
      out.push({ key: 'fatture', type: 'fatture', label: 'Fatture', sign: 1, dateCol: i, amountCol: i + 1, labelCol: i + 2 })
      i += 2
    } else if (v.startsWith('saldato')) {
      const dateCol = at(i + 1) === 'data' ? i + 1 : null
      const labelCol = at(i + 2).startsWith('descrizione') ? i + 2 : at(i + 1).startsWith('descrizione') ? i + 1 : i
      out.push({ key: 'saldato', type: 'saldato', label: 'Saldato', sign: -1, amountCol: i, dateCol, labelCol })
      i = Math.max(i, labelCol)
    } else if (at(i + 1) === 'costo' && v !== 'costo') {
      const subtract = subtractWords.some((w) => w && v.includes(norm(w)))
      out.push({ key: `voce-${i}`, type: 'voce', label: cellText(header[i]), sign: subtract ? -1 : 1, dateCol: null, labelCol: i, amountCol: i + 1 })
      i += 1
    }
  }
  return out
}

function hintFor(l: Layout): string {
  if (l.type === 'fatture') return 'Soldi che devi avere.'
  if (l.type === 'saldato') return 'Già ricevuto: in sottrazione.'
  return l.sign === 1 ? 'In aggiunta al tuo avere.' : 'Scalata da quanto Creact ti deve.'
}

export function parseLedger(grid: Cell[][], subtractWords: string[] = DEFAULT_SUBTRACT_WORDS): Ledger {
  const layouts = findLayouts(grid[0] ?? [], subtractWords)
  const groups: LedgerGroup[] = layouts.map((layout) => {
    const entries: LedgerEntry[] = []
    const skipped: number[] = []
    for (let r = 1; r < grid.length; r++) {
      const row = grid[r] ?? []
      const blockCells = [layout.dateCol, layout.amountCol, layout.labelCol].filter((c): c is number => c !== null)
      if (blockCells.some((c) => SUMMARY_ROW.test(norm(row[c])))) continue
      const rawAmount = row[layout.amountCol]
      if (isBlank(rawAmount)) continue
      const amount = parseCellAmount(rawAmount)
      if (amount === null) {
        skipped.push(r + 1)
        continue
      }
      const label = layout.labelCol === layout.amountCol ? '' : cellText(row[layout.labelCol])
      entries.push({
        row: r + 1,
        date: layout.dateCol === null ? null : cellText(row[layout.dateCol]) || null,
        label,
        amount,
        carryover: /\banno\b/.test(norm(label)),
      })
    }
    const sum = (es: LedgerEntry[]) => es.reduce((s, e) => s + cents(e.amount), 0) / 100
    const carryover = sum(entries.filter((e) => e.carryover))
    const current = sum(entries.filter((e) => !e.carryover))
    return {
      key: layout.key,
      type: layout.type,
      label: layout.type === 'voce' ? titleCase(layout.label) : layout.label,
      sign: layout.sign,
      hint: hintFor(layout),
      hasDates: layout.dateCol !== null,
      entries,
      skipped,
      carryover,
      current,
      total: (cents(carryover) + cents(current)) / 100,
      cols: { date: layout.dateCol, amount: layout.amountCol, label: layout.labelCol },
    }
  })
  // ordine: prima ciò che aggiunge, poi ciò che sottrae (saldato in fondo)
  const order = (g: LedgerGroup) => (g.type === 'fatture' ? 0 : g.type === 'saldato' ? 3 : g.sign === 1 ? 1 : 2)
  groups.sort((a, b) => order(a) - order(b))
  const balance = groups.reduce((s, g) => s + g.sign * cents(g.total), 0) / 100
  const missing: string[] = []
  if (!groups.some((g) => g.type === 'fatture')) missing.push('DATA | COSTO | Descrizione')
  if (!groups.some((g) => g.type === 'saldato')) missing.push('SALDATO')
  const summaryIdx = grid.findIndex((row, i) => i > 0 && (row ?? []).some((c) => norm(c) === 'totale'))
  return { groups, balance, missing, sheetBalance: findSheetBalance(grid), summaryRow: summaryIdx > 0 ? summaryIdx + 1 : null }
}

/**
 * Dove scrivere una nuova riga di un blocco: la prima riga libera (tutte le celle
 * del blocco vuote) dopo l'ultima già usata e sopra la riga TOTALE. Se non c'è
 * spazio, si inserisce una riga nuova al posto della riga TOTALE (che scende di uno).
 */
export function planLedgerWrite(grid: Cell[][], ledger: Ledger, key: string): { row: number; insert: boolean } {
  const g = ledger.groups.find((x) => x.key === key)
  if (!g) throw new Error('Voce non trovata nel foglio.')
  const cols = [g.cols.date, g.cols.amount, g.cols.label].filter((c): c is number => c !== null)
  let last = 1
  for (let r = 2; r <= grid.length; r++) {
    if (ledger.summaryRow !== null && r >= ledger.summaryRow) break
    if (cols.some((c) => !isBlank(grid[r - 1]?.[c]))) last = r
  }
  const end = ledger.summaryRow ?? Number.POSITIVE_INFINITY
  for (let r = last + 1; r < end; r++) {
    if (cols.every((c) => isBlank(grid[r - 1]?.[c]))) return { row: r, insert: false }
  }
  return { row: ledger.summaryRow!, insert: true }
}

/**
 * Dopo l'inserimento di una riga sopra TOTALE, Google non allarga gli intervalli che
 * finivano proprio sulla riga prima (es. SUM(B3:B41) con la nuova riga 42): li allarghiamo noi.
 */
export function extendRanges(formula: string, oldEnd: number, newEnd: number): string {
  return formula.replace(/(\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?)(\d+)(?!\d)/g, (m, head: string, end: string) =>
    Number(end) === oldEnd ? `${head}${newEnd}` : m,
  )
}

export function columnLetter(index: number): string {
  let n = index + 1
  let s = ''
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

function findSheetBalance(grid: Cell[][]): number | null {
  for (const row of grid) {
    const i = row.findIndex((c) => norm(c) === 'differenza')
    if (i < 0) continue
    for (const c of row.slice(i + 1)) {
      const n = isBlank(c) ? null : parseCellAmount(c)
      if (n !== null) return n
    }
  }
  return null
}

/** Estrae l'ID del foglio da un link di Google Sheets (o lo restituisce se è già un ID). */
export function sheetIdFromUrl(input: string): string | null {
  const s = input.trim()
  const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/)
  if (m) return m[1]
  return /^[a-zA-Z0-9_-]{20,}$/.test(s) ? s : null
}

/* ------------------------------------------------------------------ */
/* Promemoria "saldata / da saldare" sulle fatture                     */
/* ------------------------------------------------------------------ */

export const INVOICE_PAID_PREFIX = 'ledger_paid_'

/** Impronta di un testo in sole lettere minuscole (cyrb53). */
function letterHash(s: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  let n = 4294967296 * (2097151 & h2) + (h1 >>> 0)
  let out = ''
  do {
    out += String.fromCharCode(97 + (n % 26))
    n = Math.floor(n / 26)
  } while (n > 0)
  return out
}

/**
 * Chiave del promemoria per ogni fattura (riga del foglio → chiave). È ricavata dal
 * contenuto (data, importo, descrizione) e non dal numero di riga, così resta giusta
 * se nel foglio si inseriscono, tolgono o riordinano righe. Se il contenuto cambia,
 * la fattura torna "da saldare". Fatture identiche sono distinte dall'ordine.
 * I riporti "ANNO …" non sono fatture e non hanno promemoria.
 * Il promemoria non entra in nessun totale.
 */
export function invoiceKeys(g: LedgerGroup, tab: string): Map<number, string> {
  const out = new Map<number, string>()
  if (g.type !== 'fatture') return out
  const seen = new Map<string, number>()
  for (const e of g.entries) {
    if (e.carryover) continue
    const content = JSON.stringify([tab, norm(e.date), cents(e.amount), norm(e.label)])
    const n = (seen.get(content) ?? 0) + 1
    seen.set(content, n)
    out.set(e.row, INVOICE_PAID_PREFIX + letterHash(`${content}#${n}`))
  }
  return out
}
