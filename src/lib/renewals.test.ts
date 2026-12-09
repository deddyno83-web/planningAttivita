import { describe, expect, it } from 'vitest'
import { addMonthsClamped } from './dates'
import { isActiveOn, nextRenewal, renewalsBetween } from './renewals'

const item = (renewal_day: number, start_date = '2026-01-01', end_date: string | null = null) => ({
  renewal_day,
  start_date,
  end_date,
})

describe('rinnovi a fine mese', () => {
  it('giorno 31: ultimo giorno nei mesi corti, poi torna al 31', () => {
    expect(renewalsBetween(item(31), '2026-01-01', '2026-06-01')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
    ])
  })

  it('anno bisestile: giorno 30 a febbraio 2028 → 29/02', () => {
    expect(renewalsBetween(item(30, '2028-01-15'), '2028-02-01', '2028-04-01')).toEqual(['2028-02-29', '2028-03-30'])
  })

  it('prima scadenza non prima della data di inizio', () => {
    expect(nextRenewal(item(10, '2026-03-15'), '2026-03-01')).toBe('2026-04-10')
    expect(nextRenewal(item(15, '2026-03-15'), '2026-03-01')).toBe('2026-03-15')
  })

  it('nessuna scadenza dopo la data di fine', () => {
    expect(renewalsBetween(item(5, '2026-01-01', '2026-03-04'), '2026-01-01', '2027-01-01')).toEqual([
      '2026-01-05',
      '2026-02-05',
    ])
    expect(nextRenewal(item(5, '2026-01-01', '2026-03-04'), '2026-03-01')).toBeNull()
  })

  it('scadenza oggi inclusa, passaggio di anno', () => {
    expect(nextRenewal(item(31), '2026-12-31')).toBe('2026-12-31')
    expect(nextRenewal(item(31), '2027-01-01')).toBe('2027-01-31')
    expect(nextRenewal(item(1), '2026-12-02')).toBe('2027-01-01')
  })

  it('addMonthsClamped', () => {
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonthsClamped('2026-12-09', 12)).toBe('2027-12-09')
  })

  it('voce attiva solo se stato attivo e dentro le date', () => {
    const base = { status: 'attivo' as const, start_date: '2026-01-01', end_date: '2026-06-30' }
    expect(isActiveOn(base, '2026-03-01')).toBe(true)
    expect(isActiveOn(base, '2026-07-01')).toBe(false)
    expect(isActiveOn({ ...base, start_date: '2026-04-01' }, '2026-03-01')).toBe(false)
    expect(isActiveOn({ ...base, status: 'pianificato' }, '2026-03-01')).toBe(false)
    expect(isActiveOn({ ...base, status: 'sospeso' }, '2026-03-01')).toBe(false)
  })
})
