// Collaboratori: con chi è condiviso un cliente, preventivo o contratto.
// Nessun collaboratore = "Solo mio" (visibile solo all'admin).
// Più collaboratori = "tutto in comune": ognuno vede l'intero record.
import { Lock, Users } from 'lucide-react'
import { useSession } from '@/auth/AuthProvider'
import { useData } from '@/hooks/DataProvider'
import type { Owned, Partner } from '@/lib/types'
import { Badge } from './ui/badge'
import { SelectFilter } from './filters'

export const SOLO_MIO = 'Solo mio'
/** Valore del filtro per i record "solo miei". */
export const MINE_FILTER = '__mine'

/** Tutti i collaboratori del record: principale per primo. */
// eslint-disable-next-line react-refresh/only-export-components
export function partnerIds(r: Owned): string[] {
  const ids = [r.partner_id, ...(r.extra_partner_ids ?? [])].filter((x): x is string => !!x)
  return [...new Set(ids)]
}

// eslint-disable-next-line react-refresh/only-export-components
export function partnerLabel(partners: Partner[] | undefined, id: string | null): string {
  if (id === null) return SOLO_MIO
  return partners?.find((p) => p.id === id)?.name ?? 'Collaboratore'
}

/**
 * Nome per le etichette degli importi ("Importo concordato Creact").
 * Senza collaboratori l'importo è quello totale del lavoro; con più
 * collaboratori i nomi sono uniti (l'importo è in comune).
 */
// eslint-disable-next-line react-refresh/only-export-components
export function amountWho(partners: Partner[] | undefined, ids: string[]): string {
  if (ids.length === 0) return 'totale'
  return ids.map((id) => partnerLabel(partners, id)).join(' + ')
}

/** Nome del collaboratore "principale": il proprio per chi non è admin, il predefinito per l'admin. */
// eslint-disable-next-line react-refresh/only-export-components
export function useMainPartnerName(): string {
  const { data } = useData()
  const p = data?.partners.find((x) => x.is_default) ?? data?.partners[0]
  return p?.name ?? 'Creact'
}

/** Come le etichette dei moduli, senza hook (per le pagine con ritorni anticipati). */
// eslint-disable-next-line react-refresh/only-export-components
export function whoFor(partners: Partner[], isAdmin: boolean, r: Owned): string {
  if (isAdmin) return amountWho(partners, partnerIds(r))
  return (partners.find((p) => p.is_default) ?? partners[0])?.name ?? 'Creact'
}

// eslint-disable-next-line react-refresh/only-export-components
export function matchesPartner(filter: string, r: Owned): boolean {
  if (filter === '') return true
  const ids = partnerIds(r)
  if (filter === MINE_FILTER) return ids.length === 0
  return ids.includes(filter)
}

/** Etichette "con chi": visibili solo all'admin (gli altri vedono solo i propri record). */
export function PartnerBadge({ of, hideDefault }: { of: Owned; hideDefault?: boolean }) {
  const { isAdmin } = useSession()
  const { data } = useData()
  if (!isAdmin) return null
  const ids = partnerIds(of)
  if (ids.length === 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 ring-1 ring-inset ring-violet-200">
        <Lock className="size-3" aria-hidden="true" /> {SOLO_MIO}
      </span>
    )
  }
  if (hideDefault && ids.length === 1 && data?.partners.find((p) => p.id === ids[0])?.is_default) return null
  return (
    <>
      {ids.map((id) => (
        <Badge key={id} tone="info" className="mr-1 gap-1">
          <Users className="size-3" aria-hidden="true" /> {partnerLabel(data?.partners, id)}
        </Badge>
      ))}
    </>
  )
}

/** Scelta dei collaboratori nei moduli (solo admin). Nessuna spunta = solo mio. */
export function PartnerChecks({ id, value, onChange }: { id: string; value: string[]; onChange: (v: string[]) => void }) {
  const { data } = useData()
  return (
    <div id={id} role="group" className="flex flex-wrap gap-x-4 gap-y-2 rounded-md border px-3 py-2.5">
      {(data?.partners ?? []).map((p) => (
        <label key={p.id} className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={value.includes(p.id)}
            onChange={(e) => onChange(e.target.checked ? [...value, p.id] : value.filter((x) => x !== p.id))}
          />
          {p.name}
        </label>
      ))}
      {value.length === 0 && (
        <span className="inline-flex items-center gap-1 text-sm text-violet-700">
          <Lock className="size-3.5" aria-hidden="true" /> {SOLO_MIO}
        </span>
      )}
    </div>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function usePartnerFilterOptions(): Array<[string, string]> {
  const { data } = useData()
  return [...(data?.partners ?? []).map((p): [string, string] => [p.id, p.name]), [MINE_FILTER, SOLO_MIO]]
}

/** Nome per le colonne degli importi in un elenco filtrato per collaboratore. */
// eslint-disable-next-line react-refresh/only-export-components
export function usePartnerColumnName(filter: string): string {
  const { data } = useData()
  const main = useMainPartnerName()
  if (filter === MINE_FILTER) return 'totale'
  if (filter) return partnerLabel(data?.partners, filter)
  return main
}

/** Filtro "Condiviso con" negli elenchi (solo admin). */
export function PartnerFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { isAdmin } = useSession()
  const options = usePartnerFilterOptions()
  if (!isAdmin) return null
  return <SelectFilter id="f-partner" label="Condiviso con" value={value} onChange={onChange} options={options} />
}

/** Etichetta della parte "collaboratore" nei riquadri della dashboard. */
// eslint-disable-next-line react-refresh/only-export-components
export function useKpiPartnerLabel(): string {
  const { isAdmin } = useSession()
  const { data } = useData()
  const main = useMainPartnerName()
  if (!isAdmin || !data) return main
  const def = data.partners.find((p) => p.is_default)?.id
  const mixed = [...data.quotes, ...data.contracts].some((r) => {
    const ids = partnerIds(r)
    return ids.length !== 1 || ids[0] !== def
  })
  return mixed ? 'Lavori' : main
}
