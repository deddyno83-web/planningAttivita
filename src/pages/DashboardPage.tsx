import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { Download, Plus } from 'lucide-react'
import { useData } from '@/hooks/DataProvider'
import { useSession } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ErrorState, LoadingState, Money, PageHeader, QuoteStatusBadge } from '@/components/common'
import { PeriodFilter } from '@/components/filters'
import { KpiCard } from '@/components/Kpi'
import { QuoteFormDialog } from '@/components/forms'
import { computeDashboard, contractDate, inPeriod, OPEN_QUOTE_STATUSES, quoteDate } from '@/lib/metrics'
import { formatDate } from '@/lib/format'
import { todayIso } from '@/lib/dates'
import { downloadXlsx } from '@/lib/exportXlsx'
import { friendlyError } from '@/lib/errors'
import { RenewalsList } from './MonthlyPage'

export function DashboardPage() {
  const { data, loading, error, reload } = useData()
  const { isAdmin, role, members, session } = useSession()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [creating, setCreating] = useState(false)
  const today = todayIso()
  const period = useMemo(() => ({ from: from || null, to: to || null }), [from, to])
  const m = useMemo(() => (data ? computeDashboard(data, role, today, period) : null), [data, role, today, period])

  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data || !m) return loading ? <LoadingState rows={6} /> : null

  const periodText =
    from || to ? `${from ? `dal ${formatDate(from)}` : ''} ${to ? `al ${formatDate(to)}` : ''}`.trim() : 'tutto il periodo'
  const recentOpen = data.quotes.filter((q) => OPEN_QUOTE_STATUSES.includes(q.status)).slice(0, 6)

  const exportAll = () => {
    const filtered = {
      ...data,
      quotes: data.quotes.filter((q) => inPeriod(quoteDate(q), period)),
      contracts: data.contracts.filter((c) => inPeriod(contractDate(c), period)),
    }
    void downloadXlsx(isAdmin ? 'gestionale-completo' : 'gestionale-operativo', filtered, {
      role,
      members,
      today,
      period,
      filterDescription:
        from || to
          ? `Preventivi per data di creazione e contratti per data di accettazione ${periodText}; clienti e costi mensili completi.`
          : 'Nessuno',
    }).catch((e) => toast.error(friendlyError(e)))
  }

  return (
    <>
      <PageHeader
        title={isAdmin ? 'Dashboard' : 'Dashboard operativa'}
        description={`Ciao ${members.find((x) => x.user_id === session.user.id)?.display_name ?? ''}. Situazione al ${formatDate(today)}.`}
        actions={
          <>
            <Button variant="outline" onClick={exportAll}>
              <Download /> {isAdmin ? 'Esporta tutto (Excel)' : 'Esporta (Excel)'}
            </Button>
            <Button onClick={() => setCreating(true)}>
              <Plus /> Nuovo preventivo
            </Button>
          </>
        }
      />

      <Card className="mb-6 flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between">
        <PeriodFilter
          dateLabel="creazione preventivi / accettazione contratti"
          from={from}
          to={to}
          onChange={(a, b) => {
            setFrom(a)
            setTo(b)
          }}
        />
        <p className="text-xs text-muted-foreground sm:max-w-sm">
          Il periodo filtra i preventivi per <strong>data di creazione</strong> e i contratti per <strong>data di accettazione</strong>. I costi mensili e i
          rinnovi sono sempre calcolati alla data odierna.
        </p>
      </Card>

      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Importi una tantum · {periodText}</h2>
      <div className="mb-8 grid gap-4 lg:grid-cols-3">
        <KpiCard
          title="Preventivi da accettare"
          count={m.openQuotes.count}
          countLabel="aperti (bozza o inviati)"
          creact={m.openQuotes.creact}
          mine={m.openQuotes.mine}
          explain="Preventivi in stato Bozza o Inviato. Valore = somma degli importi preventivati definiti. I preventivi accettati/convertiti escono da qui e vengono contati solo nel contratto: nessun doppio conteggio."
        />
        <KpiCard
          title="Contratti attivi · valore concordato"
          count={m.activeContracts.count}
          countLabel="da avviare o in corso"
          creact={m.activeContracts.creact}
          mine={m.activeContracts.mine}
          footer={m.suspendedContracts > 0 ? <p className="text-xs text-muted-foreground">{m.suspendedContracts} sospesi non inclusi</p> : undefined}
          explain="Contratti in stato Da avviare o In corso. Valore = somma degli importi concordati definiti. Non è un incasso."
        />
        <KpiCard
          title="Sviluppi completati · valore finale"
          count={m.completedContracts.count}
          countLabel="completati"
          creact={m.completedContracts.creact}
          mine={m.completedContracts.mine}
          explain="Contratti in stato Completato. Valore = somma degli importi finali definiti; gli importi finali mancanti sono segnalati e NON sostituiti dai concordati."
        />
      </div>

      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Ricorrenti mensili · al {formatDate(today)}</h2>
      <div className="mb-8 grid gap-4 lg:grid-cols-3">
        <KpiCard
          title="Totale mensile attivo"
          count={m.monthlyActive.count}
          countLabel="voci attive"
          creact={m.monthlyActive.creact}
          mine={m.monthlyActive.mine}
          explain="Somma mensile delle voci Attive in corso oggi. Indicatore separato dagli importi una tantum: non vanno sommati."
        />
        <KpiCard
          title="Proiezione 12 mesi"
          badge={<Badge tone="warning">Stima</Badge>}
          creact={m.annualEstimate.creact}
          mine={m.annualEstimate.mine}
          explain="Stima: importo mensile × scadenze nei prossimi 12 mesi per ogni voce Attiva. Non è denaro incassato."
        />
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              <Link to="/mensili" className="hover:underline">
                Rinnovi nei prossimi 30 giorni
              </Link>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <RenewalsList renewals={m.upcomingRenewals} isAdmin={isAdmin} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>Preventivi aperti recenti</CardTitle>
          <Link to="/preventivi?stato=inviato" className="text-sm text-primary hover:underline">
            Vedi inviati
          </Link>
        </CardHeader>
        <CardContent>
          {recentOpen.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nessun preventivo aperto.</p>
          ) : (
            <ul className="divide-y">
              {recentOpen.map((q) => (
                <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <Link to={`/preventivi/${q.id}`} className="min-w-0 hover:underline">
                    <span className="font-mono text-xs text-muted-foreground">{q.code}</span> <span className="font-medium">{q.title}</span>
                  </Link>
                  <span className="flex items-center gap-3 text-sm">
                    <QuoteStatusBadge status={q.status} />
                    <Money value={q.amount_creact} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      {isAdmin && (
        <p className="mt-6 text-xs text-muted-foreground">
          Nessun indicatore rappresenta utile, margine o incassato. Gli importi Creact e i tuoi sono valori indipendenti e non vengono sommati tra loro.
        </p>
      )}
      <QuoteFormDialog open={creating} onOpenChange={setCreating} />
    </>
  )
}
