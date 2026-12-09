import { describe, expect, it } from 'vitest'
import { formatDate, formatEuro, parseAmountInput } from './format'
import { sumAmounts } from './money'

describe('formati', () => {
  it('date gg/mm/aaaa', () => {
    expect(formatDate('2026-02-05')).toBe('05/02/2026')
    expect(formatDate('2026-12-31T23:30:00Z')).toBe('01/01/2027') // fuso Europe/Rome
  })
  it('euro e non definito', () => {
    expect(formatEuro(null)).toBe('Non definito')
    expect(formatEuro(0)).toMatch(/0,00/)
    expect(formatEuro(1234.5)).toMatch(/1\.234,50/)
  })
  it('parsing importi: vuoto ≠ zero', () => {
    expect(parseAmountInput('')).toBeNull()
    expect(parseAmountInput('0')).toBe(0)
    expect(parseAmountInput('1.234,56')).toBe(1234.56)
    expect(parseAmountInput('1234.5')).toBe(1234.5)
    expect(parseAmountInput('1.000')).toBe(1000)
    expect(parseAmountInput('€ 99,9')).toBe(99.9)
    expect(parseAmountInput('-5')).toBeUndefined()
    expect(parseAmountInput('abc')).toBeUndefined()
    expect(parseAmountInput('1,234')).toBeUndefined()
  })
  it('somme senza errori di arrotondamento e con mancanti separati', () => {
    expect(sumAmounts([0.1, 0.2, null, 0])).toEqual({ total: 0.3, defined: 3, missing: 1 })
  })
})
