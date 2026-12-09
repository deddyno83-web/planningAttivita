#!/usr/bin/env node
// Backup degli allegati dal bucket privato "allegati" a una cartella locale.
//
// Uso (dal proprio computer, MAI in GitHub Actions pubbliche né nel frontend):
//   SUPABASE_URL=https://xxx.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/backup-allegati.mjs ./backup/allegati-2026-12-09
//
// La chiave service_role bypassa la RLS: tienila solo in una variabile
// d'ambiente temporanea, non salvarla in file del repository.
import { createClient } from '@supabase/supabase-js'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
const dest = process.argv[2]
if (!url || !key || !dest) {
  console.error('Imposta SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e indica la cartella di destinazione.')
  process.exit(1)
}
const supabase = createClient(url, key, { auth: { persistSession: false } })
const BUCKET = 'allegati'

async function list(prefix) {
  const out = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.storage.from(BUCKET).list(prefix, { limit: 1000, offset })
    if (error) throw error
    for (const entry of data) {
      const full = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.id === null) out.push(...(await list(full))) // cartella
      else out.push(full)
    }
    if (data.length < 1000) break
  }
  return out
}

const files = await list('')
console.log(`File trovati: ${files.length}`)
let ok = 0
for (const name of files) {
  const { data, error } = await supabase.storage.from(BUCKET).download(name)
  if (error) {
    console.error(`ERRORE ${name}: ${error.message}`)
    continue
  }
  const target = path.join(dest, ...name.split('/'))
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, Buffer.from(await data.arrayBuffer()))
  ok++
}
console.log(`Scaricati ${ok}/${files.length} file in ${dest}`)
if (ok !== files.length) process.exit(2)
