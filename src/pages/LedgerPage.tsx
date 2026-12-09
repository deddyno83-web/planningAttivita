import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router'
import { toast } from 'sonner'
import { ExternalLink, Link2, Minus, Plus, RefreshCw } from 'lucide-react'
import { useSession } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { Explain, Field, LoadingState, Money, PageHeader, PrivateBadge } from '@/components/common'
import { getAdminSetting, setAdminSetting } from '@/lib/api'
import { friendlyError } from '@/lib/errors'
import { getSheetsToken, GoogleAccessError, hasGoogleToken, readSheetTab } from '@/lib/google'
import { parseLedger, sheetIdFromUrl, type Ledger, type LedgerGroup } from '@/lib/ledger'
import { cn } from '@/lib/utils'

const SETTING_KEY = 'ledger_sheet'
const TAB = '2026'
const REFRESH_MS = 60_000

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ok'; ledger: Ledger; at: Date }
  | { status: 'error'; message: string; needsLogin: boolean }

function errorMessage(e: unknown): string {
  return e instanceof GoogleAccessError ? e.message : friendlyError(e)
}

function GroupCard({ g }: { g: LedgerGroup }) {
  const [open, setOpen] = useState(false)
  const positive = g.sign === 1
  return (
    <Card>
      <CardContent className="pt-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-medium">{g.label}</p>
            <p className="text-xs text-muted-foreground">{g.hint}</p>
          </div>
          <Badge tone={positive ? 'success' : 'warning'}>
            {positive ? <Plus className="size-3" aria-hidden="true" /> : <Minus className="size-3" aria-hidden="true" />}
            {positive ? 'aggiunge' : 'sottrae'}
          </Badge>
        </div>
        <p className={cn('mt-3 text-2xl font-semibold tabular', positive ? 'text-emerald-700' : 'text-amber-700')}>
          {positive ? '' : '− '}
          <Money value={g.total} />
        </p>
        <dl className="mt-2 grid grid-cols-2 gap-x-3 text-xs text-muted-foreground">
          <dt>Riporto anno precedente</dt>
          <dd className="text-right tabular">
            <Money value={g.carryover} />
          </dd>
          <dt>Movimenti {TAB}</dt>
          <dd className="text-right tabular">
            <Money value={g.current} />
          </dd>
        </dl>
        {g.skipped.length > 0 && (
          <p className="mt-2 text-xs text-amber-700">
            Importo non leggibile alle righe {g.skipped.join(', ')}: non contato.
          </p>
        )}
        {g.entries.length > 0 && (
          <div className="mt-3">
            <button
              type="button"
              className="text-xs font-medium text-primary hover:underline"
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
            >
              {open ? 'Nascondi' : 'Mostra'} le {g.entries.length} righe
            </button>
            {open && (
              <div className="mt-2 max-h-80 overflow-auto rounded border">
                <Table>
                  <THead>
                    <TR>
                      <TH>Riga</TH>
                      {g.hasDates ? <TH>Data</TH> : null}
                      <TH>Descrizione</TH>
                      <TH className="text-right">Importo</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {g.entries.map((e) => (
                      <TR key={e.row} className={cn(e.carryover && 'bg-muted/50 font-medium')}>
                        <TD className="tabular text-muted-foreground">{e.row}</TD>
                        {g.hasDates ? <TD className="whitespace-nowrap">{e.date ?? ''}</TD> : null}
                        <TD>{e.label}</TD>
                        <TD className="text-right tabular">
                          <Money value={e.amount} />
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export function LedgerPage() {
  const { isAdmin } = useSession()
  const [sheetUrl, setSheetUrl] = useState<string | null>(null)
  const [settingLoaded, setSettingLoaded] = useState(false)
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState(false)
  const [state, setState] = useState<State>({ status: 'idle' })

  useEffect(() => {
    if (!isAdmin) return
    getAdminSetting(SETTING_KEY)
      .then((v) => {
        setSheetUrl(v)
        setDraft(v ?? '')
        setEditing(!v)
      })
      .catch((e) => toast.error(friendlyError(e)))
      .finally(() => setSettingLoaded(true))
  }, [isAdmin])

  const sheetId = useMemo(() => (sheetUrl ? sheetIdFromUrl(sheetUrl) : null), [sheetUrl])

  const load = useCallback(
    async (interactive: boolean) => {
      if (!sheetId) return
      if (!interactive && !hasGoogleToken()) {
        setState({ status: 'error', message: 'Collega il tuo account Google per leggere il foglio.', needsLogin: true })
        return
      }
      setState((s) => (s.status === 'ok' ? s : { status: 'loading' }))
      try {
        const token = await getSheetsToken(interactive)
        const grid = await readSheetTab(token, sheetId, TAB)
        setState({ status: 'ok', ledger: parseLedger(grid), at: new Date() })
      } catch (e) {
        setState({ status: 'error', message: errorMessage(e), needsLogin: e instanceof GoogleAccessError && !hasGoogleToken() })
      }
    },
    [sheetId],
  )

  // Prima lettura senza aprire finestre (se il token è già in memoria), poi ogni minuto
  // mentre la pagina è visibile: i dati seguono il foglio "in tempo reale".
  useEffect(() => {
    if (!sheetId) return
    void load(false)
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible' && hasGoogleToken()) void load(false)
    }, REFRESH_MS)
    return () => window.clearInterval(t)
  }, [sheetId, load])

  if (!isAdmin) return <Navigate to="/" replace />
  if (!settingLoaded) return <LoadingState />

  const saveLink = async () => {
    const id = sheetIdFromUrl(draft)
    if (!id) {
      toast.error('Incolla il link completo del foglio Google.')
      return
    }
    try {
      await setAdminSetting(SETTING_KEY, draft.trim())
      setSheetUrl(draft.trim())
      setEditing(false)
      toast.success('Foglio collegato')
    } catch (e) {
      toast.error(friendlyError(e))
    }
  }

  const ledger = state.status === 'ok' ? state.ledger : null

  return (
    <>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2">
            Conti con Creact <PrivateBadge />
          </span>
        }
        description={`Letto dal tuo foglio Google, scheda “${TAB}”. Visibile solo a te.`}
        actions={
          sheetId && !editing ? (
            <>
              <Button variant="outline" onClick={() => void load(true)} disabled={state.status === 'loading'}>
                <RefreshCw className={cn(state.status === 'loading' && 'animate-spin')} /> Aggiorna
              </Button>
              <Button variant="outline" asChild>
                <a href={`https://docs.google.com/spreadsheets/d/${sheetId}/edit`} target="_blank" rel="noreferrer noopener">
                  <ExternalLink /> Apri il foglio
                </a>
              </Button>
            </>
          ) : undefined
        }
      />

      {(editing || !sheetId) && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Collega il foglio</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <Field label="Link del foglio Google" htmlFor="ledger-url" hint="Il link resta salvato solo per te. Il foglio non viene reso pubblico.">
              <Input id="ledger-url" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" />
            </Field>
            <div className="flex gap-2">
              <Button onClick={() => void saveLink()}>
                <Link2 /> Salva link
              </Button>
              {sheetId && (
                <Button variant="outline" onClick={() => setEditing(false)}>
                  Annulla
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {sheetId && !editing && (
        <>
          {state.status === 'error' && (
            <Card className="mb-6 border-amber-200 bg-amber-50">
              <CardContent className="flex flex-col gap-3 pt-5 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-amber-900">{state.message}</p>
                <Button onClick={() => void load(true)}>{state.needsLogin ? 'Collega Google' : 'Riprova'}</Button>
              </CardContent>
            </Card>
          )}
          {state.status === 'loading' && <LoadingState rows={4} />}

          {ledger && (
            <>
              <Card className="mb-6 border-violet-200">
                <CardContent className="pt-5">
                  <p className="text-sm text-muted-foreground">Totale da avere da Creact</p>
                  <p className={cn('mt-1 text-4xl font-semibold tabular', ledger.balance < 0 && 'text-rose-700')}>
                    <Money value={ledger.balance} />
                  </p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {ledger.groups.map((g, i) => (
                      <span key={g.key} className="whitespace-nowrap">
                        {i > 0 && (g.sign === 1 ? ' + ' : ' − ')}
                        {g.label} <Money value={g.total} />
                      </span>
                    ))}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Aggiornato alle {state.status === 'ok' && state.at.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })} · si aggiorna da
                    solo ogni minuto mentre la pagina è aperta.
                  </p>
                  {ledger.sheetBalance !== null && (
                    <p className={cn('mt-2 text-sm', Math.round(ledger.sheetBalance * 100) === Math.round(ledger.balance * 100) ? 'text-emerald-700' : 'text-amber-700')}>
                      {Math.round(ledger.sheetBalance * 100) === Math.round(ledger.balance * 100) ? (
                        <>Coincide con la DIFFERENZA del foglio.</>
                      ) : (
                        <>
                          Attenzione: la DIFFERENZA scritta nel foglio è <Money value={ledger.sheetBalance} />. Controlla le formule del foglio o le righe segnalate.
                        </>
                      )}
                    </p>
                  )}
                  {ledger.missing.length > 0 && (
                    <p className="mt-2 text-sm text-amber-700">
                      Colonne non trovate nel foglio: {ledger.missing.join(', ')}. Controlla le intestazioni in riga 1.
                    </p>
                  )}
                </CardContent>
              </Card>

              <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {ledger.groups.map((g) => (
                  <GroupCard key={g.key} g={g} />
                ))}
              </div>

              <Explain>
                Da avere = Fatture + le altre voci con colonna COSTO − Macchina − Saldato. Le colonne sono riconosciute dalle intestazioni in riga 1
                (DATA/COSTO/Descrizione, ogni “Nome | COSTO”, SALDATO): una nuova voce aggiunta al foglio compare da sola e si somma all'avere.
                Le righe “ANNO …” sono il riporto dell'anno precedente e sono incluse nel totale. Un importo non leggibile viene segnalato e non contato.
              </Explain>
            </>
          )}

          <p className="mt-6 text-xs text-muted-foreground">
            <button type="button" className="text-primary hover:underline" onClick={() => setEditing(true)}>
              Cambia il foglio collegato
            </button>
          </p>
        </>
      )}
    </>
  )
}
