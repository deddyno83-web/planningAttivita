import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import writeXlsxFile from 'write-excel-file/node'
import { buildExportSheets, toWorkbook } from './export'
import { client, contract, emptyDataset, monthly, quote } from './fixtures.test-utils'

function dataset() {
  const ds = emptyDataset()
  ds.clients = [client('c1', '=HYPERLINK("http://evil","clic")')]
  ds.quotes = [quote('q1', { status: 'inviato', amount_creact: 1000, description: '+SUM(1,2)' })]
  ds.contracts = [contract('k1', { agreed_creact: 0, final_creact: null })]
  ds.monthly = [monthly('m1', { amount_creact: 99.5, renewal_day: 31 })]
  ds.quotePrivate.set('q1', { quote_id: 'q1', amount_mine: 424242, proposed_monthly_mine: null, version: 1, updated_at: '' })
  ds.contractPrivate.set('k1', { contract_id: 'k1', agreed_mine: 434343, final_mine: null, paid_mine: true, paid_mine_on: '2026-12-01', version: 1, updated_at: '' })
  ds.monthlyPrivate.set('m1', { item_id: 'm1', monthly_mine: 444444, version: 1, updated_at: '' })
  return ds
}
const base = { members: [], today: '2026-12-09' }

async function xlsxXml(sheets: ReturnType<typeof buildExportSheets>): Promise<string> {
  const buffer = await writeXlsxFile(toWorkbook(sheets) as never).toBuffer()
  const files = unzipSync(new Uint8Array(buffer))
  return Object.entries(files)
    .filter(([name]) => name.endsWith('.xml'))
    .map(([, data]) => strFromU8(data))
    .join('\n')
}

describe('export Excel', () => {
  it('admin: tutti i fogli incluso riepilogo e colonne personali', () => {
    const sheets = buildExportSheets(dataset(), { ...base, role: 'admin' })
    expect(sheets.map((s) => s.name)).toEqual([
      'Clienti',
      'Preventivi',
      'Contratti e sviluppi',
      'Costi mensili',
      'Riepilogo economico',
    ])
    const prev = sheets[1]
    expect(prev.columns.some((c) => c.header === 'Importo preventivato mio')).toBe(true)
  })

  it('Creact: niente riepilogo, niente colonne né valori personali', async () => {
    const sheets = buildExportSheets(dataset(), { ...base, role: 'creact' })
    expect(sheets.map((s) => s.name)).not.toContain('Riepilogo economico')
    for (const s of sheets) {
      expect(s.columns.some((c) => /mio\b/i.test(c.header))).toBe(false)
      for (const r of s.rows) expect(r.length).toBe(s.columns.length)
    }
    const xml = await xlsxXml(sheets)
    for (const secret of ['424242', '434343', '444444', 'mio']) expect(xml).not.toContain(secret)
  })

  it('file .xlsx reale, testi utente mai come formule, importi non definiti distinti', async () => {
    const sheets = buildExportSheets(dataset(), { ...base, role: 'admin' })
    const buffer = await writeXlsxFile(toWorkbook(sheets) as never).toBuffer()
    // firma ZIP (PK) = Office Open XML, non un CSV rinominato
    expect(buffer[0]).toBe(0x50)
    expect(buffer[1]).toBe(0x4b)
    const xml = await xlsxXml(sheets)
    expect(xml).not.toMatch(/<f>/)
    expect(xml).toContain('=HYPERLINK')
    expect(xml).toContain('Non definito')
    expect(xml).toContain('dd/mm/yyyy')
  })
})
