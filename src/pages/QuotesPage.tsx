import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { Download, Plus } from 'lucide-react'
import { useData } from '@/hooks/DataProvider'
import { useSession } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { EmptyState, ErrorState, LoadingState, Money, PageHeader, QuoteStatusBadge, TotalLine } from '@/components/common'
import { FilterBar, PeriodFilter, SearchFilter, SelectFilter } from '@/components/filters'
import { QuoteFormDialog } from '@/components/forms'
import { PartnerBadge, PartnerFilter, matchesPartner, usePartnerColumnName } from '@/components/Partners'
import { QUOTE_STATUS } from '@/lib/labels'
import { formatDate } from '@/lib/format'
import { inPeriod, quoteDate } from '@/lib/metrics'
import { matches } from '@/lib/search'
import { sumAmounts } from '@/lib/money'
import { downloadXlsx } from '@/lib/exportXlsx'
import { todayIso } from '@/lib/dates'
import { friendlyError } from '@/lib/errors'

export function QuotesPage() {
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
  const converted = useMemo(() => new Map(data?.contracts.filter((c) => c.quote_id).map((c) => [c.quote_id!, c])), [data])

  const rows = useMemo(() => {
    if (!data) return []
    return data.quotes.filter(
      (q) =>
        matchesPartner(f.partner, q.partner_id) &&
        (!f.client || q.client_id === f.client) &&
        (!f.status || q.status === f.status) &&
        inPeriod(quoteDate(q), { from: f.from || null, to: f.to || null }) &&
        matches(f.q, q.code, q.title, clientsById.get(q.client_id)?.name),
    )
  }, [data, f.client, f.status, f.from, f.to, f.q, f.partner, clientsById])
  const who = usePartnerColumnName(f.partner)

  const active = Object.values(f).some(Boolean)
  const totalCreact = sumAmounts(rows.map((q) => q.amount_creact))
  const totalMine = isAdmin ? sumAmounts(rows.map((q) => data?.quotePrivate.get(q.id)?.amount_mine ?? null)) : null

  const describeFilters = () =>
    [
      f.q && `ricerca "${f.q}"`,
      f.client && `cliente ${clientsById.get(f.client)?.name ?? ''}`,
      f.status && `stato ${QUOTE_STATUS[f.status as keyof typeof QUOTE_STATUS]}`,
      (f.from || f.to) && `creati ${f.from ? `dal ${formatDate(f.from)}` : ''} ${f.to ? `al ${formatDate(f.to)}` : ''}`.trim(),
    ]
      .filter(Boolean)
      .join('; ') || 'Nessuno'

  return (
    <>
      <PageHeader
        title="Preventivi"
        actions={
          <>
            <Button
              variant="outline"
              disabled={!data || rows.length === 0}
              onClick={() =>
                data &&
                void downloadXlsx('preventivi', { ...data, quotes: rows }, {
                  role,
                  members,
                  today: todayIso(),
                  sheets: ['preventivi'],
                  filterDescription: describeFilters(),
                }).catch((e) => toast.error(friendlyError(e)))
              }
            >
              <Download /> Esporta Excel
            </Button>
            <Button onClick={() => setCreating(true)}>
              <Plus /> Nuovo preventivo
            </Button>
          </>
        }
      />
      <FilterBar active={active} onReset={() => setParams(new URLSearchParams(), { replace: true })}>
        <SearchFilter value={f.q} onChange={(v) => set({ q: v })} placeholder="Codice, titolo, cliente…" />
        <SelectFilter
          id="f-client"
          label="Cliente"
          value={f.client}
          onChange={(v) => set({ cliente: v })}
          options={(data?.clients ?? []).map((c) => [c.id, c.name])}
        />
        <SelectFilter id="f-status" label="Stato" value={f.status} onChange={(v) => set({ stato: v })} options={Object.entries(QUOTE_STATUS)} />
        <PartnerFilter value={f.partner} onChange={(v) => set({ con: v })} />
        <PeriodFilter dateLabel="data di creazione" from={f.from} to={f.to} onChange={(a, b) => set({ dal: a, al: b })} />
      </FilterBar>

      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <LoadingState />
      ) : rows.length === 0 ? (
        <EmptyState
          title={active ? 'Nessun preventivo corrisponde ai filtri' : 'Nessun preventivo'}
          action={!active && <Button onClick={() => setCreating(true)}>Nuovo preventivo</Button>}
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
                <TH className="hidden lg:table-cell">Creato il</TH>
                <TH className="text-right">Preventivato {who}</TH>
                {isAdmin && <TH className="text-right">Preventivato mio</TH>}
                <TH className="hidden md:table-cell">Contratto</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((q) => (
                <TR key={q.id}>
                  <TD>
                    <Link to={`/preventivi/${q.id}`} className="font-medium text-primary hover:underline whitespace-nowrap">
                      {q.code}
                    </Link>
                  </TD>
                  <TD>
                    {q.title} <PartnerBadge partnerId={q.partner_id} hideDefault />
                  </TD>
                  <TD className="hidden md:table-cell">{clientsById.get(q.client_id)?.name}</TD>
                  <TD>
                    <QuoteStatusBadge status={q.status} />
                  </TD>
                  <TD className="hidden lg:table-cell tabular">{formatDate(q.created_at)}</TD>
                  <TD className="text-right">
                    <Money value={q.amount_creact} />
                  </TD>
                  {isAdmin && (
                    <TD className="text-right">
                      <Money value={data?.quotePrivate.get(q.id)?.amount_mine ?? null} />
                    </TD>
                  )}
                  <TD className="hidden md:table-cell">
                    {converted.get(q.id) ? (
                      <Link to={`/contratti/${converted.get(q.id)!.id}`} className="text-primary hover:underline">
                        {converted.get(q.id)!.code}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <div className="flex flex-col gap-1 border-t bg-muted/40 px-4 py-3 text-sm sm:flex-row sm:flex-wrap sm:gap-6">
            <span className="font-medium">{rows.length} preventivi in elenco</span>
            <TotalLine label={`Totale preventivato ${who}`} sum={totalCreact} />
            {totalMine && <TotalLine label="Totale preventivato mio" sum={totalMine} />}
            <span className="text-xs text-muted-foreground sm:basis-full">
              Somme dei soli importi definiti nell'elenco filtrato; i due totali sono indipendenti e non vanno sommati.
            </span>
          </div>
        </Card>
      )}
      <QuoteFormDialog open={creating} onOpenChange={setCreating} defaultClientId={f.client || undefined} onSaved={(id) => void navigate(`/preventivi/${id}`)} />
    </>
  )
}
