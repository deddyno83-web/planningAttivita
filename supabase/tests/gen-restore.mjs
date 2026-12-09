// Legge il JSON di admin_backup() da stdin e stampa lo script ripristino.sql (stesso codice dell'app).
import { buildRestoreSql } from '../../src/lib/backup.ts'
let s = ''
for await (const c of process.stdin) s += c
process.stdout.write(buildRestoreSql(JSON.parse(s)))
