import { addDays, addMonthsClamped, timestampToIsoDate, type IsoDate } from './dates'
import { sumAmounts, type AmountSum } from './money'
import { isActiveOn, nextRenewal, renewalsBetween } from './renewals'
import type { Client, Contract, ContractStatus, Dataset, MonthlyItem, Quote, QuoteStatus, Role } from './types'

/*
 * DEFINIZIONE DEGLI INDICATORI
 * Ogni indicatore è calcolato separatamente per Creact e per l'amministratore
 * ("mio"). Gli importi non definiti NON sono trattati come zero: sono esclusi
 * dalla somma e conteggiati a parte. Importi una tantum e mensili non vengono
 * mai sommati nello stesso indicatore.
 *
 * - Preventivi aperti: stato Bozza o Inviato. Valore = somma importi preventivati.
 *   Un preventivo accettato/convertito esce da questo indicatore, quindi il suo
 *   valore non è mai contato due volte (vive solo nel contratto).
 * - Contratti attivi: stato Attivo (lavoro in corso o con parte mensile).
 *   Valore = somma importi concordati.
 * - Contratti chiusi: stato Chiuso (una tantum concluso). Valore = importo
 *   finale se indicato, altrimenti concordato (vedi contractValue).
 * - Totale mensile attivo: voci in stato Attivo con data inizio ≤ oggi e fine
 *   assente o ≥ oggi. Le voci proposte nei preventivi non contano.
 * - Stima prossimi 12 mesi: per ogni voce Attiva, importo mensile × numero di
 *   scadenze nei prossimi 12 mesi (rispettando la data di fine). È una STIMA,
 *   non denaro incassato.
 * - Rinnovi prossimi 30 giorni: scadenze delle voci Attive tra oggi e oggi+30.
 *
 * Filtro periodo: per i preventivi si applica alla data di creazione; per i
 * contratti alla data di accettazione (se assente, alla data di creazione).
 * Le voci mensili si riferiscono sempre alla data odierna.
 */

export const OPEN_QUOTE_STATUSES: QuoteStatus[] = ['bozza', 'inviato']
export const ACTIVE_CONTRACT_STATUSES: ContractStatus[] = ['attivo']

/** Valore di un contratto: importo finale se indicato, altrimenti il concordato. */
export function contractValue(finalAmount: number | null | undefined, agreed: number | null | undefined): number | null {
  return finalAmount ?? agreed ?? null
}

export interface Period {
  from?: IsoDate | null
  to?: IsoDate | null
}

export function inPeriod(date: IsoDate, period?: Period): boolean {
  if (!period) return true
  if (period.from && date < period.from) return false
  if (period.to && date > period.to) return false
  return true
}

export function quoteDate(q: Pick<Quote, 'created_at'>): IsoDate {
  return timestampToIsoDate(q.created_at)
}

export function contractDate(c: Pick<Contract, 'accepted_on' | 'created_at'>): IsoDate {
  return c.accepted_on ?? timestampToIsoDate(c.created_at)
}

export interface PairSum {
  count: number
  creact: AmountSum
  /** null per Creact: i suoi dati non contengono importi personali. */
  mine: AmountSum | null
}

export interface UpcomingRenewal {
  item: MonthlyItem
  date: IsoDate
  contract: Contract | undefined
  client: Client | undefined
  creact: number | null
  mine: number | null | undefined
}

export interface DashboardMetrics {
  today: IsoDate
  openQuotes: PairSum
  activeContracts: PairSum
  closedContracts: PairSum
  monthlyActive: PairSum
  annualEstimate: PairSum
  upcomingRenewals: UpcomingRenewal[]
}

function pair<T>(rows: T[], isAdmin: boolean, creact: (r: T) => number | null, mine: (r: T) => number | null): PairSum {
  return {
    count: rows.length,
    creact: sumAmounts(rows.map(creact)),
    mine: isAdmin ? sumAmounts(rows.map(mine)) : null,
  }
}

export function computeDashboard(ds: Dataset, role: Role, today: IsoDate, period?: Period): DashboardMetrics {
  const isAdmin = role === 'admin'

  const openQuotes = ds.quotes.filter(
    (q) => OPEN_QUOTE_STATUSES.includes(q.status) && inPeriod(quoteDate(q), period),
  )
  const periodContracts = ds.contracts.filter((c) => inPeriod(contractDate(c), period))
  const activeContracts = periodContracts.filter((c) => ACTIVE_CONTRACT_STATUSES.includes(c.status))
  const closed = periodContracts.filter((c) => c.status === 'chiuso')

  const activeMonthly = ds.monthly.filter((m) => isActiveOn(m, today))
  const mineMonthly = (m: MonthlyItem) => ds.monthlyPrivate.get(m.id)?.monthly_mine ?? null

  // Stima 12 mesi: importo × numero di scadenze, voce per voce.
  const horizon = addMonthsClamped(today, 12)
  const statusActive = ds.monthly.filter((m) => m.status === 'attivo')
  const estimateRows = statusActive.map((m) => ({ m, n: renewalsBetween(m, today, horizon).length }))
  const mult = (v: number | null, n: number) => (v === null ? null : Math.round(v * 100 * n) / 100)
  const annualEstimate: PairSum = {
    count: estimateRows.filter((r) => r.n > 0).length,
    creact: sumAmounts(estimateRows.filter((r) => r.n > 0).map((r) => mult(r.m.amount_creact, r.n))),
    mine: isAdmin
      ? sumAmounts(estimateRows.filter((r) => r.n > 0).map((r) => mult(mineMonthly(r.m), r.n)))
      : null,
  }

  const limit = addDays(today, 30)
  const contractsById = new Map(ds.contracts.map((c) => [c.id, c]))
  const clientsById = new Map(ds.clients.map((c) => [c.id, c]))
  const upcomingRenewals: UpcomingRenewal[] = statusActive
    .map((item) => ({ item, date: nextRenewal(item, today) }))
    .filter((r): r is { item: MonthlyItem; date: IsoDate } => r.date !== null && r.date <= limit)
    .map(({ item, date }) => {
      const contract = contractsById.get(item.contract_id)
      return {
        item,
        date,
        contract,
        client: contract ? clientsById.get(contract.client_id) : undefined,
        creact: item.amount_creact,
        mine: isAdmin ? mineMonthly(item) : undefined,
      }
    })
    .sort((a, b) => a.date.localeCompare(b.date))

  return {
    today,
    openQuotes: pair(openQuotes, isAdmin, (q) => q.amount_creact, (q) => ds.quotePrivate.get(q.id)?.amount_mine ?? null),
    activeContracts: pair(
      activeContracts,
      isAdmin,
      (c) => c.agreed_creact,
      (c) => ds.contractPrivate.get(c.id)?.agreed_mine ?? null,
    ),
    closedContracts: pair(
      closed,
      isAdmin,
      (c) => contractValue(c.final_creact, c.agreed_creact),
      (c) => {
        const p = ds.contractPrivate.get(c.id)
        return contractValue(p?.final_mine, p?.agreed_mine)
      },
    ),
    monthlyActive: pair(activeMonthly, isAdmin, (m) => m.amount_creact, mineMonthly),
    annualEstimate,
    upcomingRenewals,
  }
}
