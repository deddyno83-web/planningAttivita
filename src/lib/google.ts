/*
 * Accesso al foglio Google dell'amministratore, direttamente dal suo browser.
 *
 * - Usa Google Identity Services (token client OAuth): l'admin acconsente con il
 *   proprio account. Il token (valido ~1 ora, rilasciato da Google) è tenuto nel
 *   browser fino alla scadenza, così riaprendo la pagina non serve ricollegarsi;
 *   viene cancellato all'uscita dall'app. Rinnovarlo senza clic richiederebbe un server.
 * - Permesso "spreadsheets" (lettura e scrittura): serve per aggiungere voci dall'app.
 * - Nessun segreto nel frontend: il Client ID OAuth è pubblico per natura.
 * - Il foglio resta privato su Google: anche conoscendone l'ID, chi non ha
 *   accesso al file (es. Creact) riceve un errore da Google.
 */

import { columnLetter, extendRanges, parseLedger, planLedgerWrite, type Cell } from './ledger'

export const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets'
const STORE_KEY = 'gc_sheets_token'
const API = 'https://sheets.googleapis.com/v4/spreadsheets'
const GIS_SRC = 'https://accounts.google.com/gsi/client'

interface TokenResponse {
  access_token?: string
  expires_in?: number
  error?: string
  error_description?: string
}
interface TokenClient {
  requestAccessToken: (o?: { prompt?: string }) => void
}
interface GoogleOauth2 {
  initTokenClient: (cfg: {
    client_id: string
    scope: string
    callback: (r: TokenResponse) => void
    error_callback?: (e: { type?: string; message?: string }) => void
  }) => TokenClient
}
declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GoogleOauth2 } }
  }
}

export class GoogleAccessError extends Error {}

let gisPromise: Promise<GoogleOauth2> | null = null
function loadGis(): Promise<GoogleOauth2> {
  if (window.google?.accounts?.oauth2) return Promise.resolve(window.google.accounts.oauth2)
  if (!gisPromise) {
    gisPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = GIS_SRC
      s.async = true
      s.onload = () => (window.google?.accounts?.oauth2 ? resolve(window.google.accounts.oauth2) : reject(new GoogleAccessError('Servizio Google non disponibile.')))
      s.onerror = () => {
        gisPromise = null
        reject(new GoogleAccessError('Impossibile caricare il servizio di accesso Google.'))
      }
      document.head.appendChild(s)
    })
  }
  return gisPromise
}

interface Stored {
  token: string
  expiresAt: number
  scope: string
}

function readStored(): Stored | null {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null') as Stored | null
    return v && v.scope === SHEETS_SCOPE && typeof v.token === 'string' ? v : null
  } catch {
    return null
  }
}

let cached: Stored | null = readStored()

export function hasGoogleToken(): boolean {
  return !!cached && cached.expiresAt > Date.now() + 60_000
}

/** Chiede (o riusa) un token per leggere i fogli. interactive=false non apre finestre. */
export async function getSheetsToken(interactive: boolean): Promise<string> {
  if (hasGoogleToken()) return cached!.token
  if (!interactive) throw new GoogleAccessError('Collega il tuo account Google per leggere il foglio.')
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined
  if (!clientId) throw new GoogleAccessError('Client Google non configurato (VITE_GOOGLE_CLIENT_ID).')
  const oauth2 = await loadGis()
  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: SHEETS_SCOPE,
      callback: (r) => {
        if (r.error || !r.access_token) {
          reject(new GoogleAccessError(r.error === 'access_denied' ? 'Accesso al foglio non concesso.' : 'Accesso Google non riuscito.'))
          return
        }
        cached = { token: r.access_token, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000, scope: SHEETS_SCOPE }
        try {
          localStorage.setItem(STORE_KEY, JSON.stringify(cached))
        } catch {
          /* archivio non disponibile: resta in memoria */
        }
        markGoogleSeen()
        resolve(r.access_token)
      },
      error_callback: (e) =>
        reject(new GoogleAccessError(e.type === 'popup_closed' ? 'Finestra di Google chiusa prima di concedere l’accesso.' : 'Accesso Google non riuscito.')),
    })
    client.requestAccessToken({ prompt: '' })
  })
}

export function forgetGoogleToken(): void {
  cached = null
  try {
    localStorage.removeItem(STORE_KEY)
  } catch {
    /* niente da fare */
  }
}

/** true se in passato l'accesso è stato concesso (per mostrare "Riconnetti"). */
export function hadGoogleToken(): boolean {
  try {
    return localStorage.getItem(STORE_KEY + '_seen') === '1'
  } catch {
    return false
  }
}
function markGoogleSeen(): void {
  try {
    localStorage.setItem(STORE_KEY + '_seen', '1')
  } catch {
    /* niente da fare */
  }
}

async function sheetsFetch<T>(token: string, url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } })
  if (res.status === 401) {
    forgetGoogleToken()
    throw new GoogleAccessError('Accesso Google scaduto: ricollega l’account.')
  }
  if (!res.ok) {
    let msg = ''
    try {
      msg = ((await res.json()) as { error?: { message?: string } }).error?.message ?? ''
    } catch {
      /* risposta non JSON */
    }
    if (res.status === 403 && /scope/i.test(msg)) {
      forgetGoogleToken()
      throw new GoogleAccessError('Serve il permesso di modifica: ricollega Google e consenti l’accesso ai fogli.')
    }
    if (res.status === 403) throw new GoogleAccessError('Il tuo account Google non può modificare questo foglio.')
    throw new GoogleAccessError('Scrittura sul foglio non riuscita.')
  }
  return (await res.json()) as T
}

const q = (tab: string, a1: string) => encodeURIComponent(`'${tab.replace(/'/g, "''")}'!${a1}`)

export interface NewLedgerEntry {
  /** aaaa-mm-gg, solo per i blocchi con data */
  date: string | null
  amount: number
  label: string
}

/** Evita che un testo venga interpretato come formula dal foglio. */
const safeText = (s: string) => (/^[=+\-@]/.test(s) ? `'${s}` : s)

/**
 * Aggiunge una riga al blocco `key` della scheda. Rilegge il foglio subito prima,
 * così la posizione è calcolata sui dati attuali. Restituisce la riga scritta.
 */
export async function appendLedgerEntry(token: string, spreadsheetId: string, tab: string, key: string, entry: NewLedgerEntry): Promise<number> {
  const grid = await readSheetTab(token, spreadsheetId, tab)
  const ledger = parseLedger(grid)
  const g = ledger.groups.find((x) => x.key === key)
  if (!g) throw new GoogleAccessError('Voce non trovata nel foglio: aggiorna la pagina.')
  const plan = planLedgerWrite(grid, ledger, key)
  const base = `${API}/${encodeURIComponent(spreadsheetId)}`

  if (plan.insert) {
    const meta = await sheetsFetch<{ sheets?: { properties?: { sheetId?: number; title?: string } }[] }>(token, `${base}?fields=sheets.properties(sheetId,title)`)
    const gid = meta.sheets?.find((s) => s.properties?.title === tab)?.properties?.sheetId
    if (gid === undefined) throw new GoogleAccessError(`Scheda “${tab}” non trovata nel foglio.`)
    await sheetsFetch(token, `${base}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({
        requests: [{ insertDimension: { range: { sheetId: gid, dimension: 'ROWS', startIndex: plan.row - 1, endIndex: plan.row }, inheritFromBefore: true } }],
      }),
    })
    // la riga TOTALE ora è plan.row + 1: allarga le somme che finivano sulla riga prima
    const totRow = plan.row + 1
    const f = await sheetsFetch<{ values?: (string | number)[][] }>(token, `${base}/values/${q(tab, `A${totRow}:Z${totRow}`)}?valueRenderOption=FORMULA`)
    const data = (f.values?.[0] ?? [])
      .map((v, i) => ({ i, v }))
      .filter((x): x is { i: number; v: string } => typeof x.v === 'string' && x.v.startsWith('='))
      .map((x) => ({ i: x.i, v: extendRanges(x.v, plan.row - 1, plan.row), old: x.v }))
      .filter((x) => x.v !== x.old)
      .map((x) => ({ range: `'${tab.replace(/'/g, "''")}'!${columnLetter(x.i)}${totRow}`, values: [[x.v]] }))
    if (data.length > 0) {
      await sheetsFetch(token, `${base}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data }) })
    }
  }

  const cells = new Map<number, string | number>()
  cells.set(g.cols.amount, entry.amount)
  if (g.cols.label !== g.cols.amount) cells.set(g.cols.label, safeText(entry.label.trim()))
  if (g.cols.date !== null) cells.set(g.cols.date, entry.date ?? '')
  const from = Math.min(...cells.keys())
  const to = Math.max(...cells.keys())
  const row: (string | number | null)[] = []
  for (let c = from; c <= to; c++) row.push(cells.has(c) ? cells.get(c)! : null)
  await sheetsFetch(token, `${base}/values/${q(tab, `${columnLetter(from)}${plan.row}:${columnLetter(to)}${plan.row}`)}?valueInputOption=USER_ENTERED`, {
    method: 'PUT',
    body: JSON.stringify({ values: [row] }),
  })
  return plan.row
}

/** Legge una scheda del foglio come griglia di valori (numeri non formattati, date come testo). */
export async function readSheetTab(token: string, spreadsheetId: string, tab: string): Promise<Cell[][]> {
  const range = encodeURIComponent(`'${tab.replace(/'/g, "''")}'!A1:Z1000`)
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (res.status === 401) {
    forgetGoogleToken()
    throw new GoogleAccessError('Accesso Google scaduto: ricollega l’account.')
  }
  if (!res.ok) {
    let msg = ''
    try {
      msg = ((await res.json()) as { error?: { message?: string } }).error?.message ?? ''
    } catch {
      /* risposta non JSON */
    }
    if (/not supported for this document/i.test(msg)) {
      throw new GoogleAccessError('Il file è un Excel (.xlsx): aprilo in Google Fogli e usa File › Salva come Fogli Google, poi collega il nuovo link.')
    }
    if (res.status === 404) throw new GoogleAccessError('Foglio non trovato: controlla il link.')
    if (res.status === 403) throw new GoogleAccessError('Il tuo account Google non ha accesso a questo foglio.')
    if (res.status === 400 && /parse range|Unable to parse/i.test(msg)) throw new GoogleAccessError(`Scheda “${tab}” non trovata nel foglio.`)
    throw new GoogleAccessError('Lettura del foglio non riuscita.')
  }
  const data = (await res.json()) as { values?: Cell[][] }
  return data.values ?? []
}
