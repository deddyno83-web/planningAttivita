/*
 * Accesso al foglio Google dell'amministratore, direttamente dal suo browser.
 *
 * - Usa Google Identity Services (token client OAuth): l'admin acconsente con il
 *   proprio account e il token resta solo in memoria in questa scheda.
 * - Nessun segreto nel frontend: il Client ID OAuth è pubblico per natura.
 * - Il foglio resta privato su Google: anche conoscendone l'ID, chi non ha
 *   accesso al file (es. Creact) riceve un errore da Google.
 */

import type { Cell } from './ledger'

export const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly'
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

let cached: { token: string; expiresAt: number } | null = null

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
        cached = { token: r.access_token, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000 }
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
