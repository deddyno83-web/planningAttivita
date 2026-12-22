import { describe, expect, it } from 'vitest'
import { columnLetter, extendRanges, invoiceKeys, parseCellAmount, parseLedger, planLedgerWrite, sheetIdFromUrl, type Cell } from './ledger'

// Dati fittizi con la stessa struttura del foglio: blocchi affiancati separati da colonne vuote.
const header: Cell[] = ['DATA', 'COSTO', 'Descrizione', '', 'Macchina', 'COSTO', '', 'Voce A Mese', 'COSTO', '', 'Voce B', 'COSTO', '', 'SALDATO', 'Data', 'Descrizione']
const grid: Cell[][] = [
  header,
  ['', 9000, 'ANNO 2025', '', 'ANNO 2025', 1200, '', 'ANNO 2025', 1200, '', '', '', '', 3000, '', 'ANNO PRECEDENTE'],
  ['', 50, 'fattura cliente A', '', 'GENNAIO', 200, '', 'GENNAIO', 100, '', 'NOVEMBRE', 50, '', 60, '', 'bonifico'],
  ['', 30, 'differenza fattura cliente C', '', '', '', '', '', '', '', '', '', '', '', '', ''],
  ['', 20, ' differenza pc', '', '', '', '', '', '', '', '', '', '', '', '', ''],
  ['', '1.000,00 €', 'fattura cliente B', '', 'FEBBRAIO', 200, '', 'FEBBRAIO', 100, '', 'DICEMBRE', 50, '', 105, '03/02/2026', 'acquisto'],
  ['', '', 'nota senza importo', '', 'MARZO', '', '', '', '', '', '', '', '', 'boh', '', 'importo illeggibile'],
  // righe di riepilogo come nel foglio vero: non vanno contate
  ['TOTALE', 10100, '', '', 'TOTALE', 1600, '', 'TOTALE', 1400, '', 'TOTALE', 100, '', 'TOTALE', 3165, ''],
  ['DIFFERENZA', '', '€ 6.835,00', '', '', '', '', '', '', '', '', '', '', '', '', ''],
]

describe('conti con Creact', () => {
  const l = parseLedger(grid)
  const byLabel = Object.fromEntries(l.groups.map((x) => [x.label, x]))

  it('riconosce i blocchi dall’intestazione e prende i nomi dal foglio', () => {
    expect(l.missing).toEqual([])
    expect(l.groups.map((g) => [g.label, g.sign])).toEqual([
      ['Fatture', 1],
      ['Voce a mese', 1],
      ['Voce b', 1],
      ['Macchina', -1],
      ['Saldato', -1],
    ])
  })

  it('separa il riporto dell’anno precedente dai movimenti', () => {
    expect(byLabel['Fatture']).toMatchObject({ carryover: 9000, current: 1100, total: 10100 })
    expect(byLabel['Macchina']).toMatchObject({ carryover: 1200, current: 400, total: 1600 })
    expect(byLabel['Voce a mese']).toMatchObject({ carryover: 1200, current: 200, total: 1400 })
    expect(byLabel['Voce b']).toMatchObject({ carryover: 0, current: 100, total: 100 })
    expect(byLabel['Saldato']).toMatchObject({ carryover: 3000, current: 165, total: 3165 })
    expect(byLabel['Saldato'].entries[2]).toMatchObject({ date: '03/02/2026', label: 'acquisto', amount: 105 })
  })

  it('da avere = fatture + voci − macchina − saldato, senza contare TOTALE/DIFFERENZA', () => {
    expect(l.balance).toBe(10100 + 1400 + 100 - 1600 - 3165)
    expect(l.sheetBalance).toBe(6835)
    expect(l.balance).toBe(l.sheetBalance)
  })

  it('importo illeggibile segnalato, righe vuote ignorate', () => {
    expect(byLabel['Fatture'].skipped).toEqual([])
    expect(byLabel['Macchina'].skipped).toEqual([])
    expect(byLabel['Saldato'].skipped).toEqual([7])
  })

  it('parole da sottrarre configurabili', () => {
    const l2 = parseLedger(grid, ['macchina', 'voce b'])
    expect(l2.groups.find((g) => g.label === 'Voce b')?.sign).toBe(-1)
    expect(l2.balance).toBe(10100 + 1400 - 100 - 1600 - 3165)
  })

  it('blocco obbligatorio mancante segnalato', () => {
    const noSaldato = grid.map((r) => r.map((c) => (c === 'SALDATO' ? 'ALTRO' : c)))
    expect(parseLedger(noSaldato).missing).toEqual(['SALDATO'])
  })
})

describe('promemoria fattura saldata', () => {
  const inv = (g: Cell[][]) => parseLedger(g).groups.find((x) => x.type === 'fatture')!
  const keys = invoiceKeys(inv(grid), '2026')

  it('solo sulle fatture, non sui riporti ANNO né sugli altri blocchi', () => {
    expect([...keys.keys()]).toEqual([3, 4, 5, 6])
    for (const g of parseLedger(grid).groups) if (g.type !== 'fatture') expect(invoiceKeys(g, '2026').size).toBe(0)
  })

  it('chiavi valide per il database e tutte diverse', () => {
    for (const k of keys.values()) expect(k).toMatch(/^[a-z_]{1,40}$/)
    expect(new Set(keys.values()).size).toBe(keys.size)
  })

  it('segue la fattura se si inseriscono righe sopra', () => {
    const moved = invoiceKeys(inv([...grid.slice(0, 2), ['', 7, 'nuova fattura'], ...grid.slice(2)]), '2026')
    for (const [row, k] of keys) expect(moved.get(row + 1)).toBe(k)
  })

  it('fatture identiche hanno promemoria distinti; importo cambiato = nuova chiave', () => {
    const twin = invoiceKeys(inv([header, ['', 50, 'x'], ['', 50, 'x'], ['', 51, 'x']]), '2026')
    expect(new Set(twin.values()).size).toBe(3)
  })
})

describe('scrittura sul foglio', () => {
  const l = parseLedger(grid)
  const key = (label: string) => l.groups.find((g) => g.label === label)!.key

  it('usa la prima riga libera del blocco sopra TOTALE', () => {
    expect(l.summaryRow).toBe(8)
    expect(planLedgerWrite(grid, l, key('Voce b'))).toEqual({ row: 7, insert: false })
    expect(planLedgerWrite(grid, l, key('Voce a mese'))).toEqual({ row: 7, insert: false })
  })

  it('se il blocco è pieno inserisce una riga al posto di TOTALE', () => {
    expect(planLedgerWrite(grid, l, 'fatture')).toEqual({ row: 8, insert: true })
    expect(planLedgerWrite(grid, l, key('Macchina'))).toEqual({ row: 8, insert: true })
  })

  it('senza riga TOTALE scrive in fondo', () => {
    const noTot = grid.slice(0, 7)
    expect(planLedgerWrite(noTot, parseLedger(noTot), 'saldato')).toEqual({ row: 8, insert: false })
  })

  it('allarga solo gli intervalli che finivano sulla riga prima di TOTALE', () => {
    expect(extendRanges('=SUM(B2:B41)', 41, 42)).toBe('=SUM(B2:B42)')
    expect(extendRanges('=SUM($N$2:$N$41)+B4', 41, 42)).toBe('=SUM($N$2:$N$42)+B4')
    expect(extendRanges('=SUM(B2:B410)', 41, 42)).toBe('=SUM(B2:B410)')
    expect(extendRanges('=B43-F43', 41, 42)).toBe('=B43-F43')
  })

  it('lettere di colonna', () => {
    expect([0, 13, 25, 26].map(columnLetter)).toEqual(['A', 'N', 'Z', 'AA'])
  })
})

describe('utilità', () => {
  it('importi', () => {
    expect(parseCellAmount('€ 1.234,50')).toBe(1234.5)
    expect(parseCellAmount(12.3)).toBe(12.3)
    expect(parseCellAmount('ciao')).toBeNull()
  })
  it('id del foglio dal link', () => {
    expect(sheetIdFromUrl('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit?gid=1#gid=1')).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz012345')
    expect(sheetIdFromUrl('non è un link')).toBeNull()
  })
})
