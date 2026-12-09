import { describe, expect, it } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { buildBackupZip, buildRestoreSql, decryptBackup, encryptBackup, BackupPasswordError, type BackupData } from './backup'

const b: BackupData = {
  format: 1,
  created_at: '2026-12-09T20:00:00Z',
  tables: [
    { name: 'clients', rows: [{ id: 'c1', name: "Rossi $bk$ l'ottico" }] },
    { name: 'empty', rows: [] },
    { name: 'attachments', rows: [{ id: 'a1', storage_path: 'quote/q1/file.pdf' }] },
  ],
}

describe('backup', () => {
  it('script di ripristino in modalità ripristino, testo protetto', () => {
    const sql = buildRestoreSql(b)
    expect(sql).toContain("set local app.restore = 'on'")
    expect(sql).toContain('$bk1$[{"id":"c1"')
    expect(sql).not.toContain('public.empty')
    expect(sql.indexOf('public.clients')).toBeLessThan(sql.indexOf('public.attachments'))
    expect(() => buildRestoreSql({ ...b, tables: [{ name: 'x; drop', rows: [{}] }] })).toThrow()
  })

  it('zip con dati, script, istruzioni e allegati', () => {
    const z = unzipSync(buildBackupZip(b, new Map([['quote/q1/file.pdf', new Uint8Array([1, 2, 3])]]), []))
    expect(Object.keys(z).sort()).toEqual(['LEGGIMI.txt', 'allegati/quote/q1/file.pdf', 'dati.json', 'ripristino.sql'])
    expect(JSON.parse(strFromU8(z['dati.json'])).tables[0].rows[0].name).toBe("Rossi $bk$ l'ottico")
  })

  it('cifratura: si apre solo con la password giusta', async () => {
    const data = new Uint8Array([9, 8, 7, 6])
    const enc = await encryptBackup(data, 'una-password-lunga')
    expect([...(await decryptBackup(enc, 'una-password-lunga'))]).toEqual([9, 8, 7, 6])
    await expect(decryptBackup(enc, 'sbagliata-sbagliata')).rejects.toBeInstanceOf(BackupPasswordError)
    await expect(encryptBackup(data, 'corta')).rejects.toThrow()
  }, 20000)
})
