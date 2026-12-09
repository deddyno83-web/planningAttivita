#!/usr/bin/env node
// Ripristino degli allegati da una cartella creata con backup-allegati.mjs.
// I percorsi (quote/<id>/..., contract/<id>/...) devono corrispondere ai record
// ripristinati nel database. I file già presenti vengono saltati.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/ripristina-allegati.mjs ./backup/allegati-2026-12-09
import { createClient } from '@supabase/supabase-js'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
const src = process.argv[2]
if (!url || !key || !src) {
  console.error('Imposta SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e indica la cartella del backup.')
  process.exit(1)
}
const supabase = createClient(url, key, { auth: { persistSession: false } })

const MIME = {
  '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.odt': 'application/vnd.oasis.opendocument.text', '.ods': 'application/vnd.oasis.opendocument.spreadsheet', '.txt': 'text/plain',
}

async function walk(dir) {
  const out = []
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...(await walk(p)))
    else out.push(p)
  }
  return out
}

let ok = 0, skipped = 0, failed = 0
for (const file of await walk(src)) {
  const name = path.relative(src, file).split(path.sep).join('/')
  const contentType = MIME[path.extname(name).toLowerCase()] ?? 'application/octet-stream'
  const { error } = await supabase.storage.from('allegati').upload(name, await readFile(file), { contentType, upsert: false })
  if (!error) ok++
  else if (/exists|Duplicate/i.test(error.message)) skipped++
  else {
    failed++
    console.error(`ERRORE ${name}: ${error.message}`)
  }
}
console.log(`Caricati ${ok}, già presenti ${skipped}, errori ${failed}`)
if (failed) process.exit(2)
