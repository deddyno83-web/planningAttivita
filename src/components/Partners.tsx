// Collaboratori: con chi è condiviso un cliente, preventivo o contratto.
// partner_id null = "Solo mio" (visibile solo all'admin).
import { Lock, Users } from 'lucide-react'
import { useSession } from '@/auth/AuthProvider'
import { useData } from '@/hooks/DataProvider'
import type { Partner } from '@/lib/types'
import { NativeSelect } from './ui/input'
import { Badge } from './ui/badge'
import { SelectFilter } from './filters'

export const SOLO_MIO = 'Solo mio'
/** Valore del filtro per i record "solo miei". */
export const MINE_FILTER = '__mine'

// eslint-disable-next-line react-refresh/only-export-components
export function partnerLabel(partners: Partner[] | undefined, id: string | null): string {
  if (id === null) return SOLO_MIO
  return partners?.find((p) => p.id === id)?.name ?? 'Collaboratore'
}

/**
 * Nome da usare nelle etichette degli importi ("Importo concordato Creact").
 * Per un record "solo mio" l'importo è quello totale del lavoro.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function amountWho(partners: Partner[] | undefined, id: string | null): string {
  return id === null ? 'totale' : partnerLabel(partners, id)
}

/** Nome del collaboratore "principale": il proprio per chi non è admin, il predefinito per l'admin. */
// eslint-disable-next-line react-refresh/only-export-components
export function useMainPartnerName(): string {
  const { data } = useData()
  const p = data?.partners.find((x) => x.is_default) ?? data?.partners[0]
  return p?.name ?? 'Creact'
}

/** Nome da mostrare per un record specifico. */
// eslint-disable-next-line react-refresh/only-export-components
export function usePartnerWho(id: string | null | undefined): string {
  const { data } = useData()
  const main = useMainPartnerName()
  if (id === undefined) return main
  return amountWho(data?.partners, id)
}

// eslint-disable-next-line react-refresh/only-export-components
export function matchesPartner(filter: string, id: string | null): boolean {
  if (filter === '') return true
  if (filter === MINE_FILTER) return id === null
  return id === filter
}

// eslint-disable-next-line react-refresh/only-export-components
export function usePartnerFilterOptions(): Array<[string, string]> {
  const { data } = useData()
  return [...(data?.partners ?? []).map((p): [string, string] => [p.id, p.name]), [MINE_FILTER, SOLO_MIO]]
}

/** Etichetta "con chi": visibile solo all'admin (gli altri vedono solo i propri record). */
export function PartnerBadge({ partnerId, hideDefault }: { partnerId: string | null; hideDefault?: boolean }) {
  const { isAdmin } = useSession()
  const { data } = useData()
  if (!isAdmin) return null
  if (hideDefault && partnerId !== null && data?.partners.find((p) => p.id === partnerId)?.is_default) return null
  if (partnerId === null) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 ring-1 ring-inset ring-violet-200">
        <Lock className="size-3" aria-hidden="true" /> {SOLO_MIO}
      </span>
    )
  }
  return (
    <Badge tone="info" className="gap-1">
      <Users className="size-3" aria-hidden="true" /> {partnerLabel(data?.partners, partnerId)}
    </Badge>
  )
}

/** Scelta del collaboratore nei moduli (solo admin). '' = solo mio. */
export function PartnerSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const { data } = useData()
  return (
    <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {(data?.partners ?? []).map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
      <option value="">{SOLO_MIO} (non visibile ad altri)</option>
    </NativeSelect>
  )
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

/** Filtro "Con" negli elenchi (solo admin). */
export function PartnerFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { isAdmin } = useSession()
  const options = usePartnerFilterOptions()
  if (!isAdmin) return null
  return <SelectFilter id="f-partner" label="Condiviso con" value={value} onChange={onChange} options={options} />
}

/** Come usePartnerWho, ma senza hook (per le pagine con ritorni anticipati). */
// eslint-disable-next-line react-refresh/only-export-components
export function whoFor(partners: Partner[], isAdmin: boolean, partnerId: string | null): string {
  if (isAdmin) return amountWho(partners, partnerId)
  return (partners.find((p) => p.is_default) ?? partners[0])?.name ?? 'Creact'
}

/** Etichetta della parte "collaboratore" nei riquadri della dashboard. */
// eslint-disable-next-line react-refresh/only-export-components
export function useKpiPartnerLabel(): string {
  const { isAdmin } = useSession()
  const { data } = useData()
  const main = useMainPartnerName()
  if (!isAdmin || !data) return main
  const def = data.partners.find((p) => p.is_default)?.id
  const mixed = [...data.quotes, ...data.contracts].some((r) => r.partner_id !== def)
  return mixed ? 'Lavori' : main
}
