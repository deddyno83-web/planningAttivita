#!/usr/bin/env node
// Backup notturno cifrato (eseguito da GitHub Actions, .github/workflows/backup.yml).
// Scarica dati + allegati con la chiave service_role, crea lo zip e lo cifra con
// BACKUP_PASSWORD: il file è leggibile solo con la password (pagina Opzioni ›
// Apri un backup cifrato). Non stampa mai dati né chiavi.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... BACKUP_PASSWORD=... \
//     node --experimental-strip-types scripts/backup-notturno.mjs ./out
import { createClient } from '@supabase/supabase-js'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { attachmentPaths, buildBackupZip, encryptBackup } from '../src/lib/backup.ts'

const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key, BACKUP_PASSWORD: password } = process.env
const outDir = process.argv[2] ?? './out'
if (!url || !key || !password) {
  console.log('Backup notturno non configurato: servono i segreti SUPABASE_SERVICE_ROLE_KEY e BACKUP_PASSWORD. Salto.')
  process.exit(0)
}
const supabase = createClient(url, key, { auth: { persistSession: false } })

const { data, error } = await supabase.rpc('admin_backup')
if (error) {
  console.error('Lettura dei dati non riuscita:', error.message)
  process.exit(1)
}
const files = new Map()
const failed = []
for (const p of attachmentPaths(data)) {
  const res = await supabase.storage.from('allegati').download(p)
  if (res.error || !res.data) failed.push(p)
  else files.set(p, new Uint8Array(await res.data.arrayBuffer()))
}
const enc = await encryptBackup(buildBackupZip(data, files, failed), password)
const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' })
await mkdir(outDir, { recursive: true })
await writeFile(path.join(outDir, `backup-gestionale-${day}.enc`), enc)

const rows = data.tables.reduce((n, t) => n + t.rows.length, 0)
await supabase.from('admin_settings').upsert({ key: 'last_nightly_backup_at', value: new Date().toISOString(), updated_at: new Date().toISOString() })
console.log(`Backup cifrato creato: ${data.tables.length} tabelle, ${rows} righe, ${files.size} allegati${failed.length ? `, ${failed.length} non scaricati` : ''}.`)
if (failed.length) process.exitCode = 2
