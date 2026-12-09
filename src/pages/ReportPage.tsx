import { useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router'
import { toast } from 'sonner'
import { CheckCircle2, Download } from 'lucide-react'
import { useData } from '@/hooks/DataProvider'
import { useSession } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { NativeSelect } from '@/components/ui/input'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { ErrorState, Explain, LoadingState, Money, PageHeader, PrivateBadge } from '@/components/common'
import { todayIso } from '@/lib/dates'
import { formatDate } from '@/lib/format'
import { contractDate } from '@/lib/metrics'
import { buildReport, monthPeriods, reportYears, unpaidContracts, yearPeriods, type ReportRow } from '@/lib/report'
import { unpaidInstallments } from '@/lib/installments'
import { useInstallmentActions } from '@/components/Installments'
import { updatePrivate } from '@/lib/api'
import { friendlyError } from '@/lib/errors'
import { downloadSheets } from '@/lib/exportXlsx'
import type { ExportSheet } from '@/lib/export'
import type { Contract } from '@/lib/types'
import { cn } from '@/lib/utils'

type Mode = 'mesi' | 'anni'

function Missing({ n }: { n: number }) {
  if (n === 0) return null
  return <span className="block text-xs text-muted-foreground">{n} non definiti</span>
}

export function ReportPage() {
  const { isAdmin } = useSession()
  const { data, loading, error, reload } = useData()
  const today = todayIso()
  const [mode, setMode] = useState<Mode>('mesi')
  const [year, setYear] = useState(Number(today.slice(0, 4)))
  const [busy, setBusy] = useState<string | null>(null)

  const years = useMemo(() => (data ? reportYears(data, today) : []), [data, today])
  const report = useMemo(() => {
    if (!data) return null
    return buildReport(data, mode === 'mesi' ? monthPeriods(year) : yearPeriods(years), today)
  }, [data, mode, year, years, today])
  const unpaid = useMemo(() => (data ? unpaidContracts(data) : []), [data])
  const unpaidRates = useMemo(() => (data ? unpaidInstallments(data, today) : []), [data, today])
  const rates = useInstallmentActions()
  const unpaidTotal = useMemo(
    () => (unpaid.reduce((s, u) => s + Math.round((u.amount ?? 0) * 100), 0) + unpaidRates.reduce((s, u) => s + Math.round((u.amount ?? 0) * 100), 0)) / 100,
    [unpaid, unpaidRates],
  )
  const clientName = (c: Contract) => data?.clients.find((x) => x.id === c.client_id)?.name ?? ''

  // Il report è riservato: Creact non lo vede nemmeno nel menu.
  if (!isAdmin) return <Navigate to="/" replace />
  if (loading && !data) return <LoadingState />
  if (error || !data || !report) return <ErrorState message={error ?? 'Dati non disponibili.'} onRetry={() => void reload()} />

  const markPaid = async (c: Contract) => {
    const priv = data.contractPrivate.get(c.id)
    setBusy(c.id)
    try {
      await updatePrivate('contract_private', c.id, priv?.version, { paid_mine: true, paid_mine_on: today })
      toast.success(`${c.code} segnato come saldato`)
      await reload()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setBusy(null)
    }
  }

  const exportReport = async () => {
    const r = report
    const sheets: ExportSheet[] = [
      {
        name: mode === 'mesi' ? `Report ${year}` : 'Report per anno',
        columns: [
          { header: 'Periodo', kind: 'text', width: 18 },
          { header: 'Una tantum mio', kind: 'euro', width: 16 },
          { header: 'Una tantum non definiti', kind: 'int', width: 12 },
          { header: 'Mensili mio', kind: 'euro', width: 16 },
          { header: 'Mensili non definiti', kind: 'int', width: 12 },
          { header: 'Totale mio', kind: 'euro', width: 16 },
          { header: 'Saldato da Creact', kind: 'euro', width: 16 },
          { header: 'Previsione', kind: 'text', width: 10 },
        ],
        rows: [
          ...r.rows.map((x) => [x.label, x.oneOff.total, x.oneOff.missing, x.monthly.total, x.monthly.missing, x.total, x.paid, x.forecast ? 'Sì' : '']),
          ['Totale', r.totals.oneOff.total, r.totals.oneOff.missing, r.totals.monthly.total, r.totals.monthly.missing, r.totals.total, r.totals.paid, ''],
        ],
      },
      {
        name: 'Da saldare',
        columns: [
          { header: 'Contratto', kind: 'text', width: 15 },
          { header: 'Cliente', kind: 'text', width: 28 },
          { header: 'Titolo', kind: 'text', width: 32 },
          { header: 'Data', kind: 'date', width: 12 },
          { header: 'Importo mio', kind: 'euro', width: 16 },
        ],
        rows: unpaid.map((u) => [u.contract.code, clientName(u.contract), u.contract.title, contractDate(u.contract), u.amount]),
      },
    ]
    try {
      await downloadSheets(mode === 'mesi' ? `mio-report-${year}` : 'mio-report-anni', today, sheets)
    } catch (e) {
      toast.error(friendlyError(e))
    }
  }

  const row = (x: ReportRow) => (
    <TR key={x.key} className={cn(x.forecast && 'text-muted-foreground')}>
      <TD className="whitespace-nowrap">
        {x.label} {x.forecast && <Badge tone="warning">Previsione</Badge>}
      </TD>
      <TD className="text-right tabular">
        <Money value={x.oneOff.total} />
        <Missing n={x.oneOff.missing} />
      </TD>
      <TD className="text-right tabular">
        <Money value={x.monthly.total} />
        <Missing n={x.monthly.missing} />
      </TD>
      <TD className="text-right font-medium tabular">
        <Money value={x.total} />
      </TD>
      <TD className="text-right tabular">{x.paid > 0 ? <Money value={x.paid} /> : <span className="text-muted-foreground">—</span>}</TD>
    </TR>
  )

  const periodTitle = mode === 'mesi' ? `Anno ${year}` : 'Tutti gli anni'

  return (
    <>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2">
            Il mio report <PrivateBadge />
          </span>
        }
        description="La tua parte, per mese, per anno e in totale. Visibile solo a te."
        actions={
          <Button variant="outline" onClick={() => void exportReport()}>
            <Download /> Esporta (Excel)
          </Button>
        }
      />

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="inline-flex rounded-lg border bg-card p-1" role="group" aria-label="Raggruppa per">
          {(['mesi', 'anni'] as Mode[]).map((m) => (
            <Button key={m} size="sm" variant={mode === m ? 'secondary' : 'ghost'} aria-pressed={mode === m} onClick={() => setMode(m)}>
              {m === 'mesi' ? 'Per mese' : 'Per anno'}
            </Button>
          ))}
        </div>
        {mode === 'mesi' && (
          <label className="flex items-center gap-2 text-sm">
            Anno
            <NativeSelect value={String(year)} onChange={(e) => setYear(Number(e.target.value))} className="w-28">
              {[...new Set([...years, year, year + 1])].sort().map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </NativeSelect>
          </label>
        )}
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="pt-5">
            <p className="text-sm text-muted-foreground">Totale mio · {periodTitle}</p>
            <p className="mt-1 text-2xl font-semibold tabular">
              <Money value={report.totals.total} />
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Una tantum <Money value={report.totals.oneOff.total} /> · Mensili <Money value={report.totals.monthly.total} />
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <p className="text-sm text-muted-foreground">Saldato da Creact · {periodTitle}</p>
            <p className="mt-1 text-2xl font-semibold tabular text-emerald-700">
              <Money value={report.totals.paid} />
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Contratti segnati “saldato a me” e rate mensili saldate, per data del saldo.</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <p className="text-sm text-muted-foreground">Da saldare · oggi</p>
            <p className="mt-1 text-2xl font-semibold tabular text-amber-700">
              <Money value={unpaidTotal} />
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{unpaid.length} {unpaid.length === 1 ? 'contratto' : 'contratti'} una tantum e {unpaidRates.length} {unpaidRates.length === 1 ? 'rata mensile scaduta' : 'rate mensili scadute'} non ancora saldati.</p>
          </CardContent>
        </Card>
      </div>

      <Card className="mb-6">
        <CardHeader>
          <CardTitle>{mode === 'mesi' ? `Mese per mese · ${year}` : 'Anno per anno'}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Periodo</TH>
                  <TH className="text-right">Una tantum</TH>
                  <TH className="text-right">Mensili</TH>
                  <TH className="text-right">Totale mio</TH>
                  <TH className="text-right">Saldato da Creact</TH>
                </TR>
              </THead>
              <TBody>
                {report.rows.map(row)}
                <TR className="border-t-2 bg-muted/40 font-semibold">
                  <TD>Totale</TD>
                  <TD className="text-right tabular">
                    <Money value={report.totals.oneOff.total} />
                  </TD>
                  <TD className="text-right tabular">
                    <Money value={report.totals.monthly.total} />
                  </TD>
                  <TD className="text-right tabular">
                    <Money value={report.totals.total} />
                  </TD>
                  <TD className="text-right tabular">
                    <Money value={report.totals.paid} />
                  </TD>
                </TR>
              </TBody>
            </Table>
          </div>
          <div className="mt-3">
            <Explain>
              Una tantum: la tua parte di ogni contratto (finale se indicato, altrimenti concordato), nel mese di accettazione. Mensili: il tuo
              canone moltiplicato per le scadenze che cadono nel periodo. Totale = una tantum + mensili. Saldato: contratti segnati “saldato a me
              da Creact” e rate mensili segnate saldate, nel mese del saldo. Una rata scaduta resta “da saldare” finché non la segni. I periodi futuri sono una previsione. Gli importi non definiti non valgono zero: sono indicati a parte.
            </Explain>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Da saldare</CardTitle>
        </CardHeader>
        <CardContent>
          {unpaidRates.length > 0 && (
            <>
              <h3 className="mb-1 text-sm font-semibold">Rate mensili scadute ({unpaidRates.length})</h3>
              <ul className="mb-4 divide-y">
                {unpaidRates.map((u) => (
                  <li key={`${u.item.id}:${u.due}`} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <span className="text-sm font-medium">{u.item.description}</span>
                      <p className="text-xs text-muted-foreground">
                        Scadenza {formatDate(u.due)}
                        {u.contract && (
                          <>
                            {' · '}
                            <Link to={`/contratti/${u.contract.id}`} className="text-primary hover:underline">
                              {u.contract.code}
                            </Link>{' '}
                            {clientName(u.contract)}
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Money value={u.amount} className="font-medium" />
                      <Button size="sm" variant="outline" disabled={rates.isBusy(u)} onClick={() => void rates.act(u, true)}>
                        <CheckCircle2 /> Saldata oggi
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              <h3 className="mb-1 text-sm font-semibold">Contratti una tantum</h3>
            </>
          )}
          {unpaid.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nessun contratto da saldare.</p>
          ) : (
            <ul className="divide-y">
              {unpaid.map((u) => (
                <li key={u.contract.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <Link to={`/contratti/${u.contract.id}`} className="font-medium text-primary hover:underline">
                      {u.contract.code}
                    </Link>{' '}
                    <span className="text-sm">{u.contract.title}</span>
                    <p className="text-xs text-muted-foreground">
                      {clientName(u.contract)} · {formatDate(contractDate(u.contract))}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Money value={u.amount} className="font-medium" />
                    <Button size="sm" variant="outline" disabled={busy === u.contract.id} onClick={() => void markPaid(u.contract)}>
                      <CheckCircle2 /> Segna saldato oggi
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  )
}
