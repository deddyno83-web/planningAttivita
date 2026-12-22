import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate } from 'react-router'
import { toast } from 'sonner'
import { CheckCircle2, Circle, ExternalLink, Link2, Minus, Plus, PlusCircle, RefreshCw } from 'lucide-react'
import { useSession } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { AmountInput, Explain, Field, LoadingState, Money, PageHeader, PrivateBadge, type AmountState } from '@/components/common'
import { DateInput } from '@/components/DateInput'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { fetchPaidInvoices, getAdminSetting, setAdminSetting, setInvoicePaid } from '@/lib/api'
import { friendlyError } from '@/lib/errors'
import { appendLedgerEntry, getSheetsToken, GoogleAccessError, hadGoogleToken, hasGoogleToken, readSheetTab, type NewLedgerEntry } from '@/lib/google'
import { invoiceKeys, parseLedger, sheetIdFromUrl, type Ledger, type LedgerGroup } from '@/lib/ledger'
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

const MONTHS = ['GENNAIO', 'FEBBRAIO', 'MARZO', 'APRILE', 'MAGGIO', 'GIUGNO', 'LUGLIO', 'AGOSTO', 'SETTEMBRE', 'OTTOBRE', 'NOVEMBRE', 'DICEMBRE']
const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function GroupCard({ g, onShow }: { g: LedgerGroup; onShow: () => void }) {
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
          <button type="button" className="mt-3 text-xs font-medium text-primary hover:underline" onClick={onShow}>
            Vedi le {g.entries.length} righe
          </button>
        )}
      </CardContent>
    </Card>
  )
}

interface InvoiceFlags {
  /** Chiavi delle fatture saldate; null = promemoria non ancora letti (o non leggibili). */
  paid: Set<string> | null
  busy: Set<string>
  onToggle: (key: string, paid: boolean) => void
}

/** Dettaglio a tutta larghezza: niente scroll interno, testo che va a capo. */
function GroupDetail({ g, flags }: { g: LedgerGroup; flags: InvoiceFlags }) {
  if (g.entries.length === 0) return <p className="py-6 text-sm text-muted-foreground">Nessuna riga.</p>
  const { paid } = flags
  const keys = invoiceKeys(g, TAB)
  const showFlags = paid !== null && keys.size > 0
  const open = showFlags ? [...keys.values()].filter((k) => !paid.has(k)).length : 0
  return (
    <>
      {g.type === 'fatture' && keys.size > 0 && (
        <p className="mb-3 text-sm text-muted-foreground">
          {showFlags ? (
            <>
              <span className={cn('font-medium', open > 0 ? 'text-rose-700' : 'text-emerald-700')}>
                {open === 0 ? 'Tutte le fatture sono saldate' : open === 1 ? '1 fattura da saldare' : `${open} fatture da saldare`}
              </span>
              {' · '}Tocca lo stato per cambiarlo. È solo un promemoria: non modifica i conti né il foglio.
            </>
          ) : (
            'Stato “saldata” delle fatture non disponibile al momento.'
          )}
        </p>
      )}
      <div className="rounded-lg border">
        <Table stack={false}>
          <THead>
            <TR>
              <TH className="w-14">Riga</TH>
              {g.hasDates ? <TH className="hidden w-28 sm:table-cell">Data</TH> : null}
              <TH>Descrizione</TH>
              <TH className="w-32 text-right">Importo</TH>
            </TR>
          </THead>
          <TBody>
            {g.entries.map((e) => {
              const key = showFlags ? keys.get(e.row) : undefined
              const isPaid = key !== undefined && paid!.has(key)
              return (
                <TR
                  key={e.row}
                  className={cn(e.carryover && 'bg-muted/50 font-medium', key && !isPaid && 'bg-rose-50 text-rose-800 shadow-[inset_4px_0_0_var(--color-rose-500)] hover:bg-rose-100/70')}
                >
                  <TD className="tabular text-muted-foreground">{e.row}</TD>
                  {g.hasDates ? <TD className="hidden whitespace-nowrap sm:table-cell">{e.date ?? ''}</TD> : null}
                  <TD className="whitespace-normal break-words">
                    {e.label || <span className="text-muted-foreground">—</span>}
                    {g.hasDates && e.date ? <span className="block text-xs text-muted-foreground sm:hidden">{e.date}</span> : null}
                    {key && (
                      <button
                        type="button"
                        aria-pressed={isPaid}
                        aria-label={`Saldata: ${e.label || `riga ${e.row}`}`}
                        title={isPaid ? 'Segna come da saldare' : 'Segna come saldata'}
                        disabled={flags.busy.has(key)}
                        onClick={() => flags.onToggle(key, !isPaid)}
                        className="mt-1 flex min-h-8 w-fit items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      >
                        <Badge tone={isPaid ? 'success' : 'danger'} className="gap-1 px-2.5 py-1">
                          {isPaid ? <CheckCircle2 className="size-3.5" aria-hidden="true" /> : <Circle className="size-3.5" aria-hidden="true" />}
                          {isPaid ? 'Saldata' : 'Da saldare'}
                        </Badge>
                      </button>
                    )}
                  </TD>
                  <TD className="text-right tabular whitespace-nowrap">
                    <Money value={e.amount} />
                  </TD>
                </TR>
              )
            })}
            <TR className="border-t-2 font-semibold">
              <TD />
              {g.hasDates ? <TD className="hidden sm:table-cell" /> : null}
              <TD>Totale {g.label}</TD>
              <TD className="text-right tabular whitespace-nowrap">
                <Money value={g.total} />
              </TD>
            </TR>
          </TBody>
        </Table>
      </div>
    </>
  )
}

function AddEntryDialog({
  open,
  onOpenChange,
  groups,
  initialKey,
  onSave,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  groups: LedgerGroup[]
  initialKey: string
  onSave: (key: string, entry: NewLedgerEntry) => Promise<void>
}) {
  const [key, setKey] = useState(initialKey)
  const [date, setDate] = useState(todayIso())
  const [amount, setAmount] = useState<AmountState>({ text: '', value: null })
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const g = groups.find((x) => x.key === key) ?? groups[0]

  useEffect(() => {
    if (!open) return
    setKey(initialKey)
    setDate(todayIso())
    setAmount({ text: '', value: null })
    setBusy(false)
  }, [open, initialKey])

  useEffect(() => {
    // per le voci mensili la descrizione è di solito il mese
    setLabel(g && g.type === 'voce' ? MONTHS[new Date().getMonth()] : '')
  }, [g?.key]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!g) return null
  const valid = typeof amount.value === 'number' && amount.value !== 0 && (!g.hasDates || date !== '')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    try {
      await onSave(g.key, { amount: amount.value as number, label, date: g.hasDates ? date : null })
      onOpenChange(false)
    } catch (err) {
      toast.error(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Aggiungi una riga al foglio</DialogTitle>
            <DialogDescription>Viene scritta direttamente nel tuo foglio Google, scheda “{TAB}”, sotto l'ultima riga della voce.</DialogDescription>
          </DialogHeader>
          <Field label="Voce" htmlFor="entry-kind">
            <select
              id="entry-kind"
              value={g.key}
              onChange={(e) => setKey(e.target.value)}
              className="h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {groups.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label} ({x.sign === 1 ? 'aggiunge' : 'sottrae'})
                </option>
              ))}
            </select>
          </Field>
          {g.hasDates && (
            <Field label="Data" htmlFor="entry-date" required>
              <DateInput id="entry-date" value={date} onChange={setDate} />
            </Field>
          )}
          <AmountInput id="entry-amount" label="Importo" state={amount} onChange={setAmount} hint="Esempio: 150 oppure 1.250,50" />
          <Field label={g.type === 'voce' ? 'Mese o descrizione' : 'Descrizione'} htmlFor="entry-label">
            <Input id="entry-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={200} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
              Annulla
            </Button>
            <Button type="submit" disabled={!valid || busy}>
              {busy ? 'Scrivo…' : 'Aggiungi al foglio'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function LedgerPage() {
  const { isAdmin } = useSession()
  const [sheetUrl, setSheetUrl] = useState<string | null>(null)
  const [settingLoaded, setSettingLoaded] = useState(false)
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState(false)
  const [state, setState] = useState<State>({ status: 'idle' })
  const [detailKey, setDetailKey] = useState<string>('fatture')
  const [adding, setAdding] = useState(false)
  const [paid, setPaid] = useState<Set<string> | null>(null)
  const [paidBusy, setPaidBusy] = useState<Set<string>>(new Set())
  /** Cresce a ogni modifica: una lettura partita prima non deve sovrascriverla. */
  const paidVersion = useRef(0)
  const detailRef = useRef<HTMLDivElement>(null)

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

  // I promemoria sono separati dal foglio: se non si leggono, i conti restano visibili.
  const loadPaid = useCallback(async () => {
    const version = paidVersion.current
    try {
      const next = await fetchPaidInvoices()
      if (version === paidVersion.current) setPaid(next)
    } catch {
      /* resta l'ultimo stato letto; se non c'è, la pagina lo segnala */
    }
  }, [])

  const togglePaid = async (key: string, value: boolean) => {
    paidVersion.current++
    setPaidBusy((s) => new Set(s).add(key))
    try {
      await setInvoicePaid(key, value)
      setPaid((s) => {
        const next = new Set(s)
        if (value) next.add(key)
        else next.delete(key)
        return next
      })
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      paidVersion.current++
      setPaidBusy((s) => {
        const next = new Set(s)
        next.delete(key)
        return next
      })
    }
  }

  const load = useCallback(
    async (interactive: boolean) => {
      if (!sheetId) return
      void loadPaid()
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
    [sheetId, loadPaid],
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

  const addEntry = async (key: string, entry: NewLedgerEntry) => {
    if (!sheetId) return
    const token = await getSheetsToken(true)
    const row = await appendLedgerEntry(token, sheetId, TAB, key, entry)
    toast.success(`Riga ${row} aggiunta al foglio`)
    setDetailKey(key)
    await load(false)
  }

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
              {state.status === 'ok' && (
                <Button onClick={() => setAdding(true)}>
                  <PlusCircle /> Aggiungi riga
                </Button>
              )}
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
                <Button onClick={() => void load(true)}>{state.needsLogin ? (hadGoogleToken() ? 'Riconnetti Google' : 'Collega Google') : 'Riprova'}</Button>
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
                      <span key={g.key} className="inline-block whitespace-nowrap">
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
                  <GroupCard
                    key={g.key}
                    g={g}
                    onShow={() => {
                      setDetailKey(g.key)
                      detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }}
                  />
                ))}
              </div>

              <div ref={detailRef} className="scroll-mt-4" />
              <Card className="mb-6">
                <CardHeader>
                  <CardTitle>Dettaglio righe</CardTitle>
                </CardHeader>
                <CardContent>
                  <Tabs value={ledger.groups.some((g) => g.key === detailKey) ? detailKey : ledger.groups[0]?.key} onValueChange={setDetailKey}>
                    <TabsList className="h-auto flex-wrap justify-start">
                      {ledger.groups.map((g) => (
                        <TabsTrigger key={g.key} value={g.key}>
                          {g.label} <span className="text-xs text-muted-foreground">{g.entries.length}</span>
                        </TabsTrigger>
                      ))}
                    </TabsList>
                    {ledger.groups.map((g) => (
                      <TabsContent key={g.key} value={g.key}>
                        <GroupDetail g={g} flags={{ paid, busy: paidBusy, onToggle: (k, v) => void togglePaid(k, v) }} />
                      </TabsContent>
                    ))}
                  </Tabs>
                </CardContent>
              </Card>

              <AddEntryDialog
                open={adding}
                onOpenChange={setAdding}
                groups={ledger.groups}
                initialKey={ledger.groups.some((g) => g.key === detailKey) ? detailKey : (ledger.groups[0]?.key ?? '')}
                onSave={addEntry}
              />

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
