import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { Download, Plus } from 'lucide-react'
import { useData } from '@/hooks/DataProvider'
import { useSession } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { ContractStatusBadge, EmptyState, ErrorState, LoadingState, Money, PageHeader, TotalLine } from '@/components/common'
import { FilterBar, PeriodFilter, SearchFilter, SelectFilter } from '@/components/filters'
import { ContractFormDialog } from '@/components/forms'
import { PartnerBadge, PartnerFilter, matchesPartner, usePartnerColumnName } from '@/components/Partners'
import { CONTRACT_STATUS } from '@/lib/labels'
import { Badge } from '@/components/ui/badge'
import { formatDate } from '@/lib/format'
import { contractDate, inPeriod } from '@/lib/metrics'
import { matches } from '@/lib/search'
import { sumAmounts } from '@/lib/money'
import { downloadXlsx } from '@/lib/exportXlsx'
import { todayIso } from '@/lib/dates'
import { friendlyError } from '@/lib/errors'

export function ContractsPage() {
  const { data, loading, error, reload } = useData()
  const { isAdmin, role, members } = useSession()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [creating, setCreating] = useState(false)
  const f = {
    q: params.get('q') ?? '',
    client: params.get('cliente') ?? '',
    status: params.get('stato') ?? '',
    from: params.get('dal') ?? '',
    to: params.get('al') ?? '',
    partner: params.get('con') ?? '',
  }
  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k))
    setParams(next, { replace: true })
  }
  const clientsById = useMemo(() => new Map(data?.clients.map((c) => [c.id, c])), [data])
  const quotesById = useMemo(() => new Map(data?.quotes.map((q) => [q.id, q])), [data])

  const rows = useMemo(() => {
    if (!data) return []
    return data.contracts.filter(
      (c) =>
        matchesPartner(f.partner, c.partner_id) &&
        (!f.client || c.client_id === f.client) &&
        (!f.status || c.status === f.status) &&
        inPeriod(contractDate(c), { from: f.from || null, to: f.to || null }) &&
        matches(f.q, c.code, c.title, clientsById.get(c.client_id)?.name, c.quote_id ? quotesById.get(c.quote_id)?.code : ''),
    )
  }, [data, f.client, f.status, f.from, f.to, f.q, f.partner, clientsById, quotesById])
  const who = usePartnerColumnName(f.partner)
  const active = Object.values(f).some(Boolean)
  const cp = (id: string) => data?.contractPrivate.get(id)

  return (
    <>
      <PageHeader
        title="Contratti/Sviluppi"
        description="Schede gestionali dei lavori concordati (non sostituiscono un contratto firmato)."
        actions={
          <>
            <Button
              variant="outline"
              disabled={!data || rows.length === 0}
              onClick={() =>
                data &&
                void downloadXlsx('contratti', { ...data, contracts: rows }, {
                  role,
                  members,
                  today: todayIso(),
                  sheets: ['contratti'],
                }).catch((e) => toast.error(friendlyError(e)))
              }
            >
              <Download /> Esporta Excel
            </Button>
            <Button onClick={() => setCreating(true)}>
              <Plus /> Nuovo manuale
            </Button>
          </>
        }
      />
      <FilterBar active={active} onReset={() => setParams(new URLSearchParams(), { replace: true })}>
        <SearchFilter value={f.q} onChange={(v) => set({ q: v })} placeholder="Codice, titolo, cliente, preventivo…" />
        <SelectFilter id="f-client" label="Cliente" value={f.client} onChange={(v) => set({ cliente: v })} options={(data?.clients ?? []).map((c) => [c.id, c.name])} />
        <SelectFilter id="f-status" label="Stato" value={f.status} onChange={(v) => set({ stato: v })} options={Object.entries(CONTRACT_STATUS)} />
        <PartnerFilter value={f.partner} onChange={(v) => set({ con: v })} />
        <PeriodFilter dateLabel="data di accettazione" from={f.from} to={f.to} onChange={(a, b) => set({ dal: a, al: b })} />
      </FilterBar>

      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <LoadingState />
      ) : rows.length === 0 ? (
        <EmptyState
          title={active ? 'Nessun contratto corrisponde ai filtri' : 'Nessun contratto'}
          description={active ? undefined : 'Converti un preventivo accettato oppure crea un contratto manuale.'}
        />
      ) : (
        <Card>
          <Table>
            <THead>
              <tr>
                <TH>Codice</TH>
                <TH>Titolo</TH>
                <TH className="hidden md:table-cell">Cliente</TH>
                <TH>Stato</TH>
                <TH className="hidden lg:table-cell">Accettato il</TH>
                <TH className="text-right">Concordato {who}</TH>
                <TH className="hidden sm:table-cell text-right">Finale {who}</TH>
                {isAdmin && <TH className="text-right">Concordato mio</TH>}
                {isAdmin && <TH className="hidden sm:table-cell text-right">Finale mio</TH>}
              </tr>
            </THead>
            <TBody>
              {rows.map((c) => (
                <TR key={c.id}>
                  <TD>
                    <Link to={`/contratti/${c.id}`} className="font-medium text-primary hover:underline whitespace-nowrap">
                      {c.code}
                    </Link>
                  </TD>
                  <TD>
                    {c.title} <PartnerBadge partnerId={c.partner_id} hideDefault />
                  </TD>
                  <TD className="hidden md:table-cell">{clientsById.get(c.client_id)?.name}</TD>
                  <TD>
                    <ContractStatusBadge status={c.status} />
                    {isAdmin && cp(c.id)?.paid_mine && (
                      <Badge tone="success" className="ml-1">
                        Saldato
                      </Badge>
                    )}
                  </TD>
                  <TD className="hidden lg:table-cell tabular">{formatDate(c.accepted_on)}</TD>
                  <TD className="text-right">
                    <Money value={c.agreed_creact} />
                  </TD>
                  <TD className="hidden sm:table-cell text-right">
                    <Money value={c.final_creact} />
                  </TD>
                  {isAdmin && (
                    <TD className="text-right">
                      <Money value={cp(c.id)?.agreed_mine ?? null} />
                    </TD>
                  )}
                  {isAdmin && (
                    <TD className="hidden sm:table-cell text-right">
                      <Money value={cp(c.id)?.final_mine ?? null} />
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
          <div className="flex flex-col gap-1 border-t bg-muted/40 px-4 py-3 text-sm sm:flex-row sm:flex-wrap sm:gap-6">
            <span className="font-medium">{rows.length} contratti in elenco</span>
            <TotalLine label={`Concordato ${who}`} sum={sumAmounts(rows.map((c) => c.agreed_creact))} />
            <TotalLine label={`Finale ${who}`} sum={sumAmounts(rows.map((c) => c.final_creact))} />
            {isAdmin && <TotalLine label="Concordato mio" sum={sumAmounts(rows.map((c) => cp(c.id)?.agreed_mine ?? null))} />}
            {isAdmin && <TotalLine label="Finale mio" sum={sumAmounts(rows.map((c) => cp(c.id)?.final_mine ?? null))} />}
            <span className="text-xs text-muted-foreground sm:basis-full">
              Somme dei soli importi definiti nell'elenco filtrato (qualsiasi stato). Concordati e finali sono valori distinti.
            </span>
          </div>
        </Card>
      )}
      <ContractFormDialog open={creating} onOpenChange={setCreating} defaultClientId={f.client || undefined} onSaved={(id) => void navigate(`/contratti/${id}`)} />
    </>
  )
}
