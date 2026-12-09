/*
 * Backup completo scaricabile dall'app (solo admin).
 *
 * Il file .zip contiene:
 *   dati.json        tutte le tabelle (da admin_backup(), in ordine di dipendenza)
 *   ripristino.sql   da incollare nell'SQL Editor di un progetto Supabase nuovo
 *                    (dopo aver eseguito le migrazioni): reinserisce tutto in
 *                    "modalità ripristino", senza rigenerare codici, autori e versioni
 *   allegati/...     i file, con gli stessi percorsi dello storage
 *   LEGGIMI.txt      istruzioni
 *
 * Questo modulo non importa nulla dall'app (solo fflate), così è usabile anche dallo
 * script del backup notturno e dai test del database.
 */

import { strToU8, zipSync, type Zippable } from 'fflate'

export interface BackupTable {
  name: string
  rows: Record<string, unknown>[]
}
export interface BackupData {
  format: number
  created_at: string
  tables: BackupTable[]
}

function dollarTag(text: string): string {
  let i = 0
  let tag = '$bk$'
  while (text.includes(tag)) tag = `$bk${++i}$`
  return tag
}

const ident = (name: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Nome di tabella non valido: ${name}`)
  return name
}

/** Script SQL di ripristino: righe già presenti (stessa chiave) vengono saltate. */
export function buildRestoreSql(b: BackupData): string {
  const out: string[] = [
    `-- Ripristino del backup del ${b.created_at}`,
    '-- Incolla tutto nell\'SQL Editor di Supabase (progetto con le migrazioni già eseguite) e premi Run.',
    'begin;',
    "set local app.restore = 'on';",
  ]
  for (const t of b.tables) {
    if (t.rows.length === 0) continue
    const name = ident(t.name)
    const json = JSON.stringify(t.rows)
    const tag = dollarTag(json)
    out.push(
      `insert into public.${name} overriding system value\n  select * from jsonb_populate_recordset(null::public.${name}, ${tag}${json}${tag}::jsonb)\n  on conflict do nothing;`,
    )
  }
  // i contatori automatici ripartono dopo l'ultimo id ripristinato
  out.push(`do $$
declare r record;
begin
  for r in select table_name, column_name from information_schema.columns
            where table_schema = 'public' and is_identity = 'YES' loop
    execute format('select setval(pg_get_serial_sequence(%L, %L), coalesce((select max(%I) from public.%I), 0) + 1, false)',
                   'public.' || r.table_name, r.column_name, r.column_name, r.table_name);
  end loop;
end $$;`)
  out.push('commit;')
  return out.join('\n\n') + '\n'
}

export function backupReadme(b: BackupData, files: number, failed: string[]): string {
  const counts = b.tables.map((t) => `  ${t.name}: ${t.rows.length}`).join('\n')
  return `BACKUP GESTIONALE CREACT
Creato il: ${b.created_at}

CONTENUTO
- dati.json: tutti i dati (anche importi riservati e utenti autorizzati). Tienilo al sicuro.
- ripristino.sql: script per rimettere i dati in un progetto Supabase.
- allegati/: ${files} file${failed.length ? ` (non scaricati: ${failed.join(', ')})` : ''}.

RIGHE PER TABELLA
${counts}

COME RIPRISTINARE (vedi anche il README del progetto, sezione Backup)
1. Crea un progetto Supabase nuovo ed esegui, in ordine, le migrazioni di supabase/migrations.
2. Apri SQL Editor, incolla il contenuto di ripristino.sql e premi Run.
3. Carica gli allegati: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/ripristina-allegati.mjs ./allegati
4. Riconfigura il login Google e gli URL come nel README.
`
}

/* ------------------------------------------------------------------ */
/* Archivio .zip                                                       */
/* ------------------------------------------------------------------ */


export function buildBackupZip(b: BackupData, files: Map<string, Uint8Array>, failed: string[]): Uint8Array {
  const tree: Zippable = {
    'dati.json': strToU8(JSON.stringify(b, null, 1)),
    'ripristino.sql': strToU8(buildRestoreSql(b)),
    'LEGGIMI.txt': strToU8(backupReadme(b, files.size, failed)),
  }
  for (const [path, bytes] of files) {
    if (path.includes('..') || path.startsWith('/')) continue
    // i file sono già compressi (pdf, immagini, office): li salviamo così come sono
    tree[`allegati/${path}`] = [bytes, { level: 0 }]
  }
  return zipSync(tree, { level: 6 })
}

/** Percorsi degli allegati elencati nel backup. */
export function attachmentPaths(b: BackupData): string[] {
  const t = b.tables.find((x) => x.name === 'attachments')
  return (t?.rows ?? []).map((r) => String(r.storage_path ?? '')).filter(Boolean)
}

/* ------------------------------------------------------------------ */
/* Cifratura (backup notturno su GitHub)                               */
/* ------------------------------------------------------------------ */
// Formato: "GCBK1" | sale (16) | iv (12) | dati cifrati AES-256-GCM.
// Chiave da password con PBKDF2-SHA256, 600.000 iterazioni. Funziona sia nel
// browser (pagina Opzioni › Apri backup cifrato) sia in Node (WebCrypto).

const MAGIC = new TextEncoder().encode('GCBK1')
const ITERATIONS = 600_000

async function deriveKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: ITERATIONS },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function encryptBackup(data: Uint8Array, password: string): Promise<Uint8Array> {
  if (password.length < 12) throw new Error('La password del backup deve avere almeno 12 caratteri.')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt)
  const enc = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, data as BufferSource))
  const out = new Uint8Array(MAGIC.length + salt.length + iv.length + enc.length)
  out.set(MAGIC, 0)
  out.set(salt, MAGIC.length)
  out.set(iv, MAGIC.length + 16)
  out.set(enc, MAGIC.length + 28)
  return out
}

export class BackupPasswordError extends Error {}

export async function decryptBackup(file: Uint8Array, password: string): Promise<Uint8Array> {
  const head = file.subarray(0, MAGIC.length)
  if (head.length !== MAGIC.length || head.some((b, i) => b !== MAGIC[i])) throw new BackupPasswordError('Questo file non è un backup cifrato del gestionale.')
  const salt = file.subarray(MAGIC.length, MAGIC.length + 16)
  const iv = file.subarray(MAGIC.length + 16, MAGIC.length + 28)
  const key = await deriveKey(password, salt)
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, file.subarray(MAGIC.length + 28) as BufferSource))
  } catch {
    throw new BackupPasswordError('Password errata o file danneggiato.')
  }
}
