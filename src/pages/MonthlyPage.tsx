import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { Download, Pencil, Plus, Trash2 } from 'lucide-react'
import { PartnerBadge, PartnerFilter, matchesPartner, usePartnerColumnName } from '@/components/Partners'
import { useData } from '@/hooks/DataProvider'
import { useSession } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { ConfirmDialog } from '@/components/ui/alert-dialog'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { EmptyState, ErrorState, LoadingState, Money, MonthlyStatusBadge, PageHeader } from '@/components/common'
import { FilterBar, SearchFilter, SelectFilter } from '@/components/filters'
import { MonthlyFormDialog } from '@/components/forms'
import { KpiCard } from '@/components/Kpi'
import { MONTHLY_STATUS } from '@/lib/labels'
import { formatDate } from '@/lib/format'
import { computeDashboard } from '@/lib/metrics'
import { nextRenewal } from '@/lib/renewals'
import { matches } from '@/lib/search'
import { diffDays, todayIso } from '@/lib/dates'
import { deleteRow } from '@/lib/api'
import { InstallmentsButton } from '@/components/Installments'
import { downloadXlsx } from '@/lib/exportXlsx'
import { friendlyError } from '@/lib/errors'
import type { MonthlyItem } from '@/lib/types'

export const RENEWAL_RULE = (
  <>
    Ogni voce si rinnova nel giorno indicato di ogni mese. Se il mese è più corto (es. giorno 31 ad aprile, o 29–31 a febbraio) la scadenza cade
    nell'ultimo giorno del mese, e il mese successivo torna al giorno originale. La prima scadenza è la prima occorrenza dalla data di inizio; nessuna
    scadenza dopo la data di fine. Una scadenza non indica un pagamento avvenuto.
  </>
)

export function RenewalsList({ renewals, isAdmin }: { renewals: ReturnType<typeof computeDashboard>['upcomingRenewals']; isAdmin: boolean }) {
  const today = todayIso()
  if (renewals.length === 0) return <p className="text-sm text-muted-foreground">Nessun rinnovo nei prossimi 30 giorni.</p>
  return (
    <ul className="divide-y">
      {renewals.map((r) => {
        const days = diffDays(today, r.date)
        return (
          <li key={r.item.id} className="flex flex-col gap-1.5 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{r.item.description}</p>
              <p className="text-xs text-muted-foreground">
                {r.client?.name}
                {r.contract && (
                  <>
                    {' · '}
                    <Link to={`/contratti/${r.contract.id}`} className="text-primary hover:underline">
                      {r.contract.code}
                    </Link>
                  </>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <Badge tone={days <= 7 ? 'warning' : 'neutral'}>
                {formatDate(r.date)} · {days === 0 ? 'oggi' : days === 1 ? 'domani' : `tra ${days} giorni`}
              </Badge>
              <span>
                <Money value={r.creact} /> <span className="text-xs text-muted-foreground">Creact</span>
                {isAdmin && (
                  <>
                    {' · '}
                    <Money value={r.mine ?? null} /> <span className="text-xs text-muted-foreground">mio</span>
                  </>
                )}
              </span>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function MonthlyPage() {
  const { data, loading, error, reload } = useData()
  const { isAdmin, role, members } = useSession()
  const [params, setParams] = useSearchParams()
  const [dialog, setDialog] = useState<{ item?: MonthlyItem } | null>(null)
  const [toDelete, setToDelete] = useState<MonthlyItem | null>(null)
  const today = todayIso()
  const f = {
    q: params.get('q') ?? '',
    status: params.get('stato') ?? '',
    client: params.get('cliente') ?? '',
    partner: params.get('con') ?? '',
  }
  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k))
    setParams(next, { replace: true })
  }

  const contractsById = useMemo(() => new Map(data?.contracts.map((c) => [c.id, c])), [data])
  const clientsById = useMemo(() => new Map(data?.clients.map((c) => [c.id, c])), [data])
  const metrics = useMemo(() => (data ? computeDashboard(data, role, today) : null), [data, role, today])

  const rows = useMemo(() => {
    if (!data) return []
    return data.monthly.filter((m) => {
      const c = contractsById.get(m.contract_id)
      return (
        (!f.status || m.status === f.status) &&
        (!f.client || c?.client_id === f.client) &&
        (!f.partner || (!!c && matchesPartner(f.partner, c.partner_id))) &&
        matches(f.q, m.description, c?.code, c?.title, c ? clientsById.get(c.client_id)?.name : '')
      )
    })
  }, [data, f.status, f.client, f.q, f.partner, contractsById, clientsById])
  const who = usePartnerColumnName(f.partner)
  const active = Object.values(f).some(Boolean)

  return (
    <>
      <PageHeader
        title="Costi mensili"
        description="Voci ricorrenti dei contratti e rinnovi. Le scadenze non indicano pagamenti avvenuti."
        actions={
          <>
            <Button
              variant="outline"
              disabled={!data || rows.length === 0}
              onClick={() =>
                data &&
                void downloadXlsx('costi-mensili', { ...data, monthly: rows }, { role, members, today, sheets: ['mensili'] }).catch((e) =>
                  toast.error(friendlyError(e)),
                )
              }
            >
              <Download /> Esporta Excel
            </Button>
            <Button onClick={() => setDialog({})} disabled={!data || data.contracts.length === 0} title={data?.contracts.length === 0 ? 'Crea prima un contratto' : undefined}>
              <Plus /> Nuova voce
            </Button>
          </>
        }
      />

      {metrics && (
        <div className="mb-6 grid gap-4 lg:grid-cols-3 *:min-w-0">
          <KpiCard
            title="Totale mensile attivo"
            count={metrics.monthlyActive.count}
            countLabel="voci attive oggi"
            creact={metrics.monthlyActive.creact}
            mine={metrics.monthlyActive.mine}
            explain="Somma degli importi mensili delle voci in stato Attivo con data di inizio già raggiunta e senza fine o con fine non ancora passata. Le voci Terminate e i canoni proposti nei preventivi non sono inclusi."
          />
          <KpiCard
            title="Proiezione 12 mesi"
            badge={<Badge tone="warning">Stima</Badge>}
            creact={metrics.annualEstimate.creact}
            mine={metrics.annualEstimate.mine}
            explain="Stima: per ogni voce Attiva, importo mensile × numero di scadenze nei prossimi 12 mesi (rispettando inizio e fine). Non è denaro incassato e non va sommata agli importi una tantum."
          />
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-medium text-muted-foreground">Rinnovi nei prossimi 30 giorni</CardTitle>
            </CardHeader>
            <CardContent>
              <RenewalsList renewals={metrics.upcomingRenewals} isAdmin={isAdmin} />
            </CardContent>
          </Card>
        </div>
      )}

      <FilterBar active={active} onReset={() => setParams(new URLSearchParams(), { replace: true })}>
        <SearchFilter value={f.q} onChange={(v) => set({ q: v })} placeholder="Servizio, contratto, cliente…" />
        <SelectFilter id="f-client" label="Cliente" value={f.client} onChange={(v) => set({ cliente: v })} options={(data?.clients ?? []).map((c) => [c.id, c.name])} />
        <SelectFilter id="f-status" label="Stato" value={f.status} onChange={(v) => set({ stato: v })} options={Object.entries(MONTHLY_STATUS)} />
        <PartnerFilter value={f.partner} onChange={(v) => set({ con: v })} />
      </FilterBar>

      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <LoadingState />
      ) : rows.length === 0 ? (
        <EmptyState
          title={active ? 'Nessuna voce corrisponde ai filtri' : 'Nessuna voce mensile'}
          description={active ? undefined : 'Le voci mensili si collegano a un contratto/sviluppo.'}
        />
      ) : (
        <Card>
          <Table>
            <THead>
              <tr>
                <TH>Servizio</TH>
                <TH className="hidden md:table-cell">Cliente / contratto</TH>
                <TH>Stato</TH>
                <TH className="hidden xl:table-cell">Inizio</TH>
                <TH className="hidden sm:table-cell">Giorno</TH>
                <TH>Prossima scadenza</TH>
                <TH className="hidden xl:table-cell">Fine</TH>
                <TH className="text-right">{who}/mese</TH>
                {isAdmin && <TH className="text-right">Mio/mese</TH>}
                {isAdmin && <TH>Rate a me</TH>}
                <TH>
                  <span className="sr-only">Azioni</span>
                </TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((m) => {
                const c = contractsById.get(m.contract_id)
                const next = m.status === 'terminato' ? null : nextRenewal(m, today)
                return (
                  <TR key={m.id}>
                    <TD className="font-medium">
                      {m.description} {c && <PartnerBadge partnerId={c.partner_id} hideDefault />}
                    </TD>
                    <TD className="hidden md:table-cell">
                      <div>{c ? clientsById.get(c.client_id)?.name : ''}</div>
                      {c && (
                        <Link to={`/contratti/${c.id}`} className="text-xs text-primary hover:underline">
                          {c.code}
                        </Link>
                      )}
                    </TD>
                    <TD>
                      <MonthlyStatusBadge status={m.status} />
                    </TD>
                    <TD className="hidden xl:table-cell tabular">{formatDate(m.start_date)}</TD>
                    <TD className="hidden sm:table-cell tabular">{m.renewal_day}</TD>
                    <TD className="tabular">{next ? formatDate(next) : '—'}</TD>
                    <TD className="hidden xl:table-cell tabular">{formatDate(m.end_date)}</TD>
                    <TD className="text-right">
                      <Money value={m.amount_creact} />
                    </TD>
                    {isAdmin && (
                      <TD className="text-right">
                        <Money value={data?.monthlyPrivate.get(m.id)?.monthly_mine ?? null} />
                      </TD>
                    )}
                    {isAdmin && (
                      <TD>
                        <InstallmentsButton item={m} />
                      </TD>
                    )}
                    <TD className="text-right whitespace-nowrap">
                      <Button variant="ghost" size="sm" onClick={() => setDialog({ item: m })} aria-label={`Modifica ${m.description}`}>
                        <Pencil />
                      </Button>
                      {isAdmin && (
                        <Button variant="ghost" size="sm" onClick={() => setToDelete(m)} aria-label={`Elimina ${m.description}`}>
                          <Trash2 />
                        </Button>
                      )}
                    </TD>
                  </TR>
                )
              })}
            </TBody>
          </Table>
        </Card>
      )}

      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
        <strong>Regola dei rinnovi.</strong> {RENEWAL_RULE}
      </p>

      <MonthlyFormDialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)} item={dialog?.item} />
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Eliminare la voce mensile?"
        description="L'operazione è definitiva. Per interrompere un servizio mantenendo lo storico imposta invece lo stato “Terminato” e la data di fine."
        confirmLabel="Elimina"
        destructive
        onConfirm={() => {
          const m = toDelete
          setToDelete(null)
          if (m)
            void deleteRow('monthly_items', m.id)
              .then(() => {
                toast.success('Voce eliminata')
                return reload()
              })
              .catch((e) => toast.error(friendlyError(e)))
        }}
      />
    </>
  )
}
