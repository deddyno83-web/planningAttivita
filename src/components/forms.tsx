import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ChevronDown, Plus } from 'lucide-react'
import { adminSetExtraPartners, insertRow, updatePrivate, updateRow } from '@/lib/api'
import { ConflictError, friendlyError } from '@/lib/errors'
import { useSession } from '@/auth/AuthProvider'
import { useData } from '@/hooks/DataProvider'
import { todayIso, parseIso } from '@/lib/dates'
import { formatEuro } from '@/lib/format'
import { CONTRACT_STATUS, MONTHLY_STATUS, QUOTE_STATUS } from '@/lib/labels'
import type { Client, Contract, Owned, ContractStatus, MonthlyItem, MonthlyStatus, Quote, QuoteStatus } from '@/lib/types'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog'
import { Button } from './ui/button'
import { Input, NativeSelect, Textarea } from './ui/input'
import { DateInput } from './DateInput'
import { AmountInput, amountState, ConflictBanner, Field, PrivateBadge, type AmountState } from './common'
import { amountWho, PartnerChecks, partnerIds, useMainPartnerName } from './Partners'

/* ------------------------------------------------------------------ */
/* Struttura comune                                                    */
/* ------------------------------------------------------------------ */

interface FormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  submitLabel: string
  canSubmit: boolean
  /** true se il record è cambiato nel database dopo l'apertura del modulo. */
  stale: boolean
  onReload: () => void
  onSubmit: () => Promise<void>
  children: ReactNode
}

function FormDialog(p: FormDialogProps) {
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (p.open) {
      setConflict(false)
      setError(null)
    }
  }, [p.open])

  const submit = async () => {
    setSaving(true)
    setError(null)
    try {
      await p.onSubmit()
      p.onOpenChange(false)
    } catch (e) {
      if (e instanceof ConflictError) setConflict(true)
      else setError(friendlyError(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={p.open} onOpenChange={p.onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <form
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            // Un modulo aperto dentro un altro (es. nuovo cliente dal preventivo)
            // non deve inviare anche quello esterno tramite il portale React.
            e.stopPropagation()
            void submit()
          }}
          noValidate
        >
          <DialogHeader>
            <DialogTitle>{p.title}</DialogTitle>
            {p.description && <DialogDescription>{p.description}</DialogDescription>}
          </DialogHeader>
          {p.children}
          {(conflict || p.stale) && (
            <ConflictBanner
              onReload={() => {
                setConflict(false)
                p.onReload()
              }}
            />
          )}
          {error && (
            <p role="alert" className="rounded-md bg-rose-50 p-3 text-sm text-rose-800">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => p.onOpenChange(false)}>
              Annulla
            </Button>
            <Button type="submit" disabled={saving || !p.canSubmit || conflict || p.stale}>
              {saving ? 'Salvataggio…' : p.submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Sezione "campi avanzati" richiudibile. */
function Advanced({ children, defaultOpen = false }: { children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="rounded-lg border">
      <button
        type="button"
        className="flex w-full items-center justify-between px-4 py-2.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        Campi avanzati
        <ChevronDown className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && <div className="grid gap-4 border-t p-4">{children}</div>}
    </div>
  )
}

const nn = (s: string) => (s.trim() === '' ? null : s.trim())
const amountsValid = (...a: AmountState[]) => a.every((x) => x.value !== undefined)

const euro = (n: number) => formatEuro(n)

/**
 * Ripartizione del totale cliente: quota collaboratore + quota mia.
 * Mostra il controllo della somma e, per l'admin, propone la quota mia.
 */
function SplitHint({
  total,
  partner,
  mine,
  who,
  onUseMine,
  onUsePartner,
}: {
  total: AmountState
  partner: AmountState
  mine?: AmountState
  who: string
  onUseMine?: (v: number) => void
  onUsePartner?: (v: number) => void
}) {
  const t = total.value
  if (t === null || t === undefined) return null
  const p = partner.value
  const m = mine?.value
  const box = 'sm:col-span-full -mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-muted/60 px-3 py-2 text-xs'
  if (mine && onUseMine && p !== null && p !== undefined && (m === null || m === undefined)) {
    const rest = Math.round((t - p) * 100) / 100
    return (
      <div className={box}>
        <span>
          Totale {euro(t)} − quota {who} {euro(p)} = <strong>{euro(rest)}</strong>
        </span>
        {rest >= 0 && (
          <Button type="button" variant="link" size="sm" className="h-auto px-0 text-xs" onClick={() => onUseMine(rest)}>
            Usa come quota mia
          </Button>
        )}
      </div>
    )
  }
  if (mine && onUsePartner && (p === null || p === undefined) && m !== null && m !== undefined) {
    const rest = Math.round((t - m) * 100) / 100
    return (
      <div className={box}>
        <span>
          Totale {euro(t)} − quota mia {euro(m)} = <strong>{euro(rest)}</strong>
        </span>
        {rest >= 0 && (
          <Button type="button" variant="link" size="sm" className="h-auto px-0 text-xs" onClick={() => onUsePartner(rest)}>
            Usa come quota {who}
          </Button>
        )}
      </div>
    )
  }
  if (mine && p !== null && p !== undefined && m !== null && m !== undefined) {
    const diff = Math.round((t - p - m) * 100) / 100
    return (
      <div className={box}>
        {diff === 0 ? (
          <span className="text-emerald-700">Quota {who} + quota mia = totale cliente ✓</span>
        ) : (
          <span className="text-amber-700">
            Quota {who} + quota mia = {euro(p + m)}: {diff > 0 ? `mancano ${euro(diff)}` : `superano di ${euro(-diff)}`} rispetto al totale cliente
          </span>
        )}
      </div>
    )
  }
  return null
}

/**
 * Restituisce la versione del record al momento dell'apertura e se nel
 * frattempo è cambiata (dati ricaricati con una versione più recente).
 */
function useBaseVersion(open: boolean, current: { version: number } | undefined, resetKey: number) {
  const [base, setBase] = useState<number | undefined>(current?.version)
  useEffect(() => {
    if (open) setBase(current?.version)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, resetKey])
  const stale = open && current !== undefined && base !== undefined && current.version !== base
  return { base, stale }
}

/** Collaboratori scelti nel modulo (solo admin): nessuno = solo mio. */
function usePartnerField() {
  const { isAdmin } = useSession()
  const { data } = useData()
  const main = useMainPartnerName()
  const defaultId = data?.partners.find((p) => p.is_default)?.id
  const [partners, setPartners] = useState<string[]>([])
  const reset = (current: Owned | undefined) => setPartners(current ? partnerIds(current) : defaultId ? [defaultId] : [])
  const setFrom = (r: Owned) => setPartners(partnerIds(r))
  const values = isAdmin ? { partner_id: partners[0] ?? null } : {}
  /** Salva i collaboratori oltre al principale (solo admin). */
  const saveExtras = async (kind: 'client' | 'quote' | 'contract', id: string) => {
    if (isAdmin) await adminSetExtraPartners(kind, id, partners.slice(1))
  }
  /** Nome per le etichette degli importi. */
  const who = isAdmin ? amountWho(data?.partners, partners) : main
  return { isAdmin, partners, setPartners, reset, setFrom, values, saveExtras, who }
}

function PartnerField({ id, pf, hint }: { id: string; pf: ReturnType<typeof usePartnerField>; hint?: string }) {
  if (!pf.isAdmin) return null
  return (
    <Field
      label="Condiviso con"
      htmlFor={id}
      hint={
        hint ??
        (pf.partners.length > 1
          ? 'Tutto in comune: ogni collaboratore spuntato e i suoi utenti vedono e modificano l’intero record.'
          : pf.partners.length
            ? 'Il collaboratore e i suoi utenti lo vedono e lo modificano.'
            : 'Nessuna spunta: visibile solo a te.')
      }
    >
      <PartnerChecks id={id} value={pf.partners} onChange={pf.setPartners} />
    </Field>
  )
}

/* ------------------------------------------------------------------ */
/* Cliente                                                             */
/* ------------------------------------------------------------------ */

export function ClientFormDialog({
  open,
  onOpenChange,
  client,
  onSaved,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  client?: Client
  onSaved?: (id: string) => void
}) {
  const { data, reload } = useData()
  const [resetKey, setResetKey] = useState(0)
  const current = client ? data?.clients.find((c) => c.id === client.id) : undefined
  const { base, stale } = useBaseVersion(open, current, resetKey)
  const [f, setF] = useState({ name: '', contact_name: '', email: '', phone: '', notes: '' })
  const pf = usePartnerField()

  useEffect(() => {
    if (!open) return
    const c = current
    pf.reset(c)
    setF({
      name: c?.name ?? '',
      contact_name: c?.contact_name ?? '',
      email: c?.email ?? '',
      phone: c?.phone ?? '',
      notes: c?.notes ?? '',
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, resetKey])

  const emailInvalid = f.email.trim() !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={client ? 'Modifica cliente' : 'Nuovo cliente'}
      submitLabel={client ? 'Salva modifiche' : 'Crea cliente'}
      canSubmit={f.name.trim() !== '' && !emailInvalid}
      stale={stale}
      onReload={() => void reload().then(() => setResetKey((k) => k + 1))}
      onSubmit={async () => {
        const values = {
          name: f.name.trim(),
          contact_name: nn(f.contact_name),
          email: nn(f.email),
          phone: nn(f.phone),
          notes: nn(f.notes),
          ...pf.values,
        }
        if (client && base !== undefined) {
          await updateRow('clients', client.id, base, values)
          await pf.saveExtras('client', client.id)
          toast.success('Cliente aggiornato')
          await reload()
          onSaved?.(client.id)
        } else {
          const id = await insertRow('clients', values)
          await pf.saveExtras('client', id)
          toast.success('Cliente creato')
          await reload()
          onSaved?.(id)
        }
      }}
    >
      <Field label="Nome o ragione sociale" htmlFor="cl-name" required>
        <Input id="cl-name" required value={f.name} maxLength={200} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Referente" htmlFor="cl-contact">
          <Input id="cl-contact" value={f.contact_name} maxLength={200} onChange={(e) => setF({ ...f, contact_name: e.target.value })} />
        </Field>
        <Field label="Telefono" htmlFor="cl-phone">
          <Input id="cl-phone" type="tel" value={f.phone} maxLength={50} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
      </div>
      <Field label="Email" htmlFor="cl-email" error={emailInvalid ? 'Indirizzo email non valido' : null}>
        <Input
          id="cl-email"
          type="email"
          value={f.email}
          maxLength={200}
          aria-invalid={emailInvalid || undefined}
          onChange={(e) => setF({ ...f, email: e.target.value })}
        />
      </Field>
      <Field label="Note" htmlFor="cl-notes">
        <Textarea id="cl-notes" value={f.notes} maxLength={5000} onChange={(e) => setF({ ...f, notes: e.target.value })} />
      </Field>
      <PartnerField
        id="cl-partner"
        pf={pf}
        hint={pf.partners.length ? undefined : 'Visibile solo a te. Se poi crei per questo cliente un preventivo condiviso, il collaboratore vedrà anche il nome del cliente.'}
      />
    </FormDialog>
  )
}

function ClientSelect({
  id,
  value,
  onChange,
  disabled,
  allowCreate,
}: {
  id: string
  value: string
  onChange: (v: string) => void
  disabled?: boolean
  /** Mostra "Nuovo cliente" per crearlo al volo e selezionarlo subito. */
  allowCreate?: boolean
}) {
  const { data } = useData()
  const [creating, setCreating] = useState(false)
  const select = (
    <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value)} required disabled={disabled}>
      <option value="">{data?.clients.length ? 'Seleziona un cliente…' : 'Nessun cliente: creane uno'}</option>
      {data?.clients.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </NativeSelect>
  )
  if (!allowCreate || disabled) return select
  return (
    <div className="space-y-1.5">
      {select}
      <Button type="button" variant="link" size="sm" className="h-auto px-0" onClick={() => setCreating(true)}>
        <Plus className="size-3.5" aria-hidden="true" />
        Nuovo cliente
      </Button>
      <ClientFormDialog
        open={creating}
        onOpenChange={setCreating}
        onSaved={(newId) => {
          onChange(newId)
          setCreating(false)
        }}
      />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Preventivo                                                          */
/* ------------------------------------------------------------------ */

export function QuoteFormDialog({
  open,
  onOpenChange,
  quote,
  defaultClientId,
  onSaved,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  quote?: Quote
  defaultClientId?: string
  onSaved?: (id: string) => void
}) {
  const { isAdmin } = useSession()
  const { data, reload } = useData()
  const [resetKey, setResetKey] = useState(0)
  const current = quote ? data?.quotes.find((q) => q.id === quote.id) : undefined
  const currentPrivate = quote ? data?.quotePrivate.get(quote.id) : undefined
  const { base, stale } = useBaseVersion(open, current, resetKey)
  const privBase = useBaseVersion(open && isAdmin, currentPrivate, resetKey)

  const [f, setF] = useState({
    client_id: '',
    title: '',
    status: 'bozza' as QuoteStatus,
    description: '',
    proposal: '',
    monthly_terms: '',
  })
  const [amountCreact, setAmountCreact] = useState<AmountState>(amountState(null))
  const [monthlyCreact, setMonthlyCreact] = useState<AmountState>(amountState(null))
  const [amountClient, setAmountClient] = useState<AmountState>(amountState(null))
  const [monthlyClient, setMonthlyClient] = useState<AmountState>(amountState(null))
  const [amountMine, setAmountMine] = useState<AmountState>(amountState(null))
  const [monthlyMine, setMonthlyMine] = useState<AmountState>(amountState(null))
  const pf = usePartnerField()

  useEffect(() => {
    if (!open) return
    const q = current
    if (q) pf.reset(q)
    else {
      const c = data?.clients.find((x) => x.id === defaultClientId)
      if (c) pf.setFrom(c)
      else pf.reset(undefined)
    }
    setF({
      client_id: q?.client_id ?? defaultClientId ?? '',
      title: q?.title ?? '',
      status: q?.status ?? 'bozza',
      description: q?.description ?? '',
      proposal: q?.proposal ?? '',
      monthly_terms: q?.monthly_terms ?? '',
    })
    setAmountCreact(amountState(q?.amount_creact ?? null))
    setMonthlyCreact(amountState(q?.proposed_monthly_creact ?? null))
    setAmountClient(amountState(q?.amount_client ?? null))
    setMonthlyClient(amountState(q?.proposed_monthly_client ?? null))
    setAmountMine(amountState(currentPrivate?.amount_mine ?? null))
    setMonthlyMine(amountState(currentPrivate?.proposed_monthly_mine ?? null))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, resetKey])

  const valid =
    f.client_id !== '' && f.title.trim() !== '' && amountsValid(amountCreact, monthlyCreact, amountMine, monthlyMine, amountClient, monthlyClient)

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={quote ? `Modifica preventivo ${quote.code}` : 'Nuovo preventivo'}
      description={quote ? undefined : 'Compila i dati essenziali: potrai completare il resto in seguito.'}
      submitLabel={quote ? 'Salva modifiche' : 'Crea preventivo'}
      canSubmit={valid}
      stale={stale || privBase.stale}
      onReload={() => void reload().then(() => setResetKey((k) => k + 1))}
      onSubmit={async () => {
        const values = {
          client_id: f.client_id,
          title: f.title.trim(),
          status: f.status,
          description: nn(f.description),
          proposal: nn(f.proposal),
          monthly_terms: nn(f.monthly_terms),
          amount_creact: amountCreact.value,
          proposed_monthly_creact: monthlyCreact.value,
          amount_client: amountClient.value,
          proposed_monthly_client: monthlyClient.value,
          ...pf.values,
        }
        const priv = { amount_mine: amountMine.value ?? null, proposed_monthly_mine: monthlyMine.value ?? null }
        let id: string
        if (quote && base !== undefined) {
          await updateRow('quotes', quote.id, base, values)
          id = quote.id
          await pf.saveExtras('quote', id)
          if (
            isAdmin &&
            (priv.amount_mine !== (currentPrivate?.amount_mine ?? null) ||
              priv.proposed_monthly_mine !== (currentPrivate?.proposed_monthly_mine ?? null))
          ) {
            await updatePrivate('quote_private', id, privBase.base, priv)
          }
          toast.success('Preventivo aggiornato')
        } else {
          id = await insertRow('quotes', values)
          await pf.saveExtras('quote', id)
          if (isAdmin && (priv.amount_mine !== null || priv.proposed_monthly_mine !== null)) {
            await updatePrivate('quote_private', id, undefined, priv)
          }
          toast.success('Preventivo creato')
        }
        await reload()
        onSaved?.(id)
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Cliente" htmlFor="q-client" required>
          <ClientSelect
            id="q-client"
            value={f.client_id}
            onChange={(v) => {
              setF({ ...f, client_id: v })
              const c = data?.clients.find((x) => x.id === v)
              if (!quote && c) pf.setFrom(c)
            }}
            allowCreate
          />
        </Field>
        <Field label="Stato" htmlFor="q-status">
          <NativeSelect id="q-status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as QuoteStatus })}>
            {Object.entries(QUOTE_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Field label="Titolo" htmlFor="q-title" required>
        <Input id="q-title" value={f.title} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} />
      </Field>
      <PartnerField id="q-partner" pf={pf} />
      <div className={isAdmin ? 'grid gap-4 sm:grid-cols-3' : 'grid gap-4 sm:grid-cols-2'}>
        <AmountInput id="q-amount-client" label="Totale chiesto al cliente" state={amountClient} onChange={setAmountClient} />
        <AmountInput id="q-amount-creact" label={`Quota ${pf.who}`} state={amountCreact} onChange={setAmountCreact} />
        {isAdmin && <AmountInput id="q-amount-mine" label="Quota mia" state={amountMine} onChange={setAmountMine} isPrivate />}
        <SplitHint
          total={amountClient}
          partner={amountCreact}
          mine={isAdmin ? amountMine : undefined}
          who={pf.who}
          onUseMine={(v) => setAmountMine(amountState(v))}
          onUsePartner={(v) => setAmountCreact(amountState(v))}
        />
      </div>
      <Advanced defaultOpen={!!quote}>
        <Field label="Descrizione" htmlFor="q-desc">
          <Textarea id="q-desc" value={f.description} maxLength={10000} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
        <Field label="Idea o proposta progettuale" htmlFor="q-proposal">
          <Textarea id="q-proposal" value={f.proposal} maxLength={10000} onChange={(e) => setF({ ...f, proposal: e.target.value })} />
        </Field>
        <Field
          label="Condizioni o costi mensili proposti"
          htmlFor="q-monthly-terms"
          hint="Sono una proposta: non entrano nei totali finché non vengono confermati nel contratto."
        >
          <Textarea
            id="q-monthly-terms"
            value={f.monthly_terms}
            maxLength={5000}
            onChange={(e) => setF({ ...f, monthly_terms: e.target.value })}
          />
        </Field>
        <div className={isAdmin ? 'grid gap-4 sm:grid-cols-3' : 'grid gap-4 sm:grid-cols-2'}>
          <AmountInput id="q-monthly-client" label="Canone mensile cliente" state={monthlyClient} onChange={setMonthlyClient} />
          <AmountInput id="q-monthly-creact" label={`Canone mensile ${pf.who}`} state={monthlyCreact} onChange={setMonthlyCreact} />
          {isAdmin && <AmountInput id="q-monthly-mine" label="Canone mensile mio" state={monthlyMine} onChange={setMonthlyMine} isPrivate />}
          <SplitHint
            total={monthlyClient}
            partner={monthlyCreact}
            mine={isAdmin ? monthlyMine : undefined}
            who={pf.who}
            onUseMine={(v) => setMonthlyMine(amountState(v))}
            onUsePartner={(v) => setMonthlyCreact(amountState(v))}
          />
        </div>
      </Advanced>
    </FormDialog>
  )
}

/* ------------------------------------------------------------------ */
/* Contratto / sviluppo                                                */
/* ------------------------------------------------------------------ */

export function ContractFormDialog({
  open,
  onOpenChange,
  contract,
  defaultClientId,
  onSaved,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  contract?: Contract
  defaultClientId?: string
  onSaved?: (id: string) => void
}) {
  const { isAdmin } = useSession()
  const { data, reload } = useData()
  const [resetKey, setResetKey] = useState(0)
  const current = contract ? data?.contracts.find((c) => c.id === contract.id) : undefined
  const currentPrivate = contract ? data?.contractPrivate.get(contract.id) : undefined
  const { base, stale } = useBaseVersion(open, current, resetKey)
  const privBase = useBaseVersion(open && isAdmin, currentPrivate, resetKey)

  const [f, setF] = useState({
    client_id: '',
    title: '',
    status: 'attivo' as ContractStatus,
    accepted_on: '',
    start_date: '',
    end_date: '',
    description: '',
    terms: '',
  })
  const [agreedCreact, setAgreedCreact] = useState(amountState(null))
  const [finalCreact, setFinalCreact] = useState(amountState(null))
  const [agreedClient, setAgreedClient] = useState(amountState(null))
  const [finalClient, setFinalClient] = useState(amountState(null))
  const [agreedMine, setAgreedMine] = useState(amountState(null))
  const [finalMine, setFinalMine] = useState(amountState(null))
  const [paid, setPaid] = useState({ paid: false, on: '' })
  const pf = usePartnerField()

  useEffect(() => {
    if (!open) return
    const c = current
    if (c) pf.reset(c)
    else {
      const cl = data?.clients.find((x) => x.id === defaultClientId)
      if (cl) pf.setFrom(cl)
      else pf.reset(undefined)
    }
    setF({
      client_id: c?.client_id ?? defaultClientId ?? '',
      title: c?.title ?? '',
      status: c?.status ?? 'attivo',
      accepted_on: c?.accepted_on ?? (c ? '' : todayIso()),
      start_date: c?.start_date ?? '',
      end_date: c?.end_date ?? '',
      description: c?.description ?? '',
      terms: c?.terms ?? '',
    })
    setAgreedCreact(amountState(c?.agreed_creact ?? null))
    setFinalCreact(amountState(c?.final_creact ?? null))
    setAgreedClient(amountState(c?.agreed_client ?? null))
    setFinalClient(amountState(c?.final_client ?? null))
    setAgreedMine(amountState(currentPrivate?.agreed_mine ?? null))
    setFinalMine(amountState(currentPrivate?.final_mine ?? null))
    setPaid({ paid: currentPrivate?.paid_mine ?? false, on: currentPrivate?.paid_mine_on ?? '' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, resetKey])

  const datesInvalid = f.start_date !== '' && f.end_date !== '' && f.end_date < f.start_date
  const valid =
    f.client_id !== '' &&
    f.title.trim() !== '' &&
    !datesInvalid &&
    amountsValid(agreedCreact, finalCreact, agreedMine, finalMine, agreedClient, finalClient)

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={contract ? `Modifica ${contract.code}` : 'Nuovo contratto/sviluppo'}
      description={
        contract
          ? 'Scheda gestionale: non sostituisce un contratto firmato.'
          : 'Creazione manuale, senza preventivo di origine. Per partire da un preventivo accettato usa “Converti in contratto”.'
      }
      submitLabel={contract ? 'Salva modifiche' : 'Crea contratto'}
      canSubmit={valid}
      stale={stale || privBase.stale}
      onReload={() => void reload().then(() => setResetKey((k) => k + 1))}
      onSubmit={async () => {
        const values = {
          client_id: f.client_id,
          title: f.title.trim(),
          status: f.status,
          accepted_on: f.accepted_on || null,
          start_date: f.start_date || null,
          end_date: f.end_date || null,
          description: nn(f.description),
          terms: nn(f.terms),
          agreed_creact: agreedCreact.value,
          final_creact: finalCreact.value,
          agreed_client: agreedClient.value,
          final_client: finalClient.value,
          ...pf.values,
        }
        const priv = {
          agreed_mine: agreedMine.value ?? null,
          final_mine: finalMine.value ?? null,
          paid_mine: paid.paid,
          paid_mine_on: paid.paid ? paid.on || todayIso() : null,
        }
        let id: string
        if (contract && base !== undefined) {
          await updateRow('contracts', contract.id, base, values)
          id = contract.id
          await pf.saveExtras('contract', id)
          if (
            isAdmin &&
            (priv.agreed_mine !== (currentPrivate?.agreed_mine ?? null) ||
              priv.final_mine !== (currentPrivate?.final_mine ?? null) ||
              priv.paid_mine !== (currentPrivate?.paid_mine ?? false) ||
              priv.paid_mine_on !== (currentPrivate?.paid_mine_on ?? null))
          ) {
            await updatePrivate('contract_private', id, privBase.base, priv)
          }
          toast.success('Contratto aggiornato')
        } else {
          id = await insertRow('contracts', values)
          await pf.saveExtras('contract', id)
          if (isAdmin && (priv.agreed_mine !== null || priv.final_mine !== null || priv.paid_mine)) {
            await updatePrivate('contract_private', id, undefined, priv)
          }
          toast.success('Contratto creato')
        }
        await reload()
        onSaved?.(id)
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Cliente"
          htmlFor="c-client"
          required
          hint={contract?.quote_id ? 'Ereditato dal preventivo di origine.' : undefined}
        >
          <ClientSelect
            id="c-client"
            value={f.client_id}
            onChange={(v) => {
              setF({ ...f, client_id: v })
              const cl = data?.clients.find((x) => x.id === v)
              if (!contract && cl) pf.setFrom(cl)
            }}
            disabled={!!contract?.quote_id}
            allowCreate
          />
        </Field>
        <Field
          label="Stato"
          htmlFor="c-status"
          hint="Attivo: lavoro in corso o con un canone mensile. Chiuso: una tantum concluso."
        >
          <NativeSelect id="c-status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as ContractStatus })}>
            {Object.entries(CONTRACT_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Field label="Titolo" htmlFor="c-title" required>
        <Input id="c-title" value={f.title} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} />
      </Field>
      <PartnerField id="c-partner" pf={pf} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Data accettazione" htmlFor="c-accepted">
          <DateInput id="c-accepted" className="sm:w-full" value={f.accepted_on} onChange={(v) => setF({ ...f, accepted_on: v })} />
        </Field>
        <Field label="Data inizio" htmlFor="c-start">
          <DateInput id="c-start" className="sm:w-full" value={f.start_date} onChange={(v) => setF({ ...f, start_date: v })} />
        </Field>
        <Field label="Data fine" htmlFor="c-end" error={datesInvalid ? 'La fine precede l’inizio' : null}>
          <DateInput id="c-end" className="sm:w-full" value={f.end_date} onChange={(v) => setF({ ...f, end_date: v })} />
        </Field>
      </div>
      <div className={isAdmin ? 'grid gap-4 sm:grid-cols-3' : 'grid gap-4 sm:grid-cols-2'}>
        <AmountInput id="c-agreed-client" label="Totale concordato cliente" state={agreedClient} onChange={setAgreedClient} />
        <AmountInput id="c-agreed-creact" label={`Quota concordata ${pf.who}`} state={agreedCreact} onChange={setAgreedCreact} />
        {isAdmin && <AmountInput id="c-agreed-mine" label="Quota concordata mia" state={agreedMine} onChange={setAgreedMine} isPrivate />}
        <SplitHint
          total={agreedClient}
          partner={agreedCreact}
          mine={isAdmin ? agreedMine : undefined}
          who={pf.who}
          onUseMine={(v) => setAgreedMine(amountState(v))}
          onUsePartner={(v) => setAgreedCreact(amountState(v))}
        />
        <AmountInput
          id="c-final-client"
          label="Totale finale cliente"
          state={finalClient}
          onChange={setFinalClient}
          hint="Facoltativo: se vuoto vale il concordato."
        />
        <AmountInput
          id="c-final-creact"
          label={`Quota finale ${pf.who}`}
          state={finalCreact}
          onChange={setFinalCreact}
          hint="Facoltativo: se vuoto vale il concordato."
        />
        {isAdmin && (
          <AmountInput
            id="c-final-mine"
            label="Quota finale mia"
            state={finalMine}
            onChange={setFinalMine}
            isPrivate
            hint="Facoltativo: se vuoto vale il concordato."
          />
        )}
        <SplitHint
          total={finalClient}
          partner={finalCreact}
          mine={isAdmin ? finalMine : undefined}
          who={pf.who}
          onUseMine={(v) => setFinalMine(amountState(v))}
          onUsePartner={(v) => setFinalCreact(amountState(v))}
        />
      </div>
      {isAdmin && (
        <div className="grid gap-3 rounded-md border border-violet-200 bg-violet-50/60 p-3 sm:grid-cols-2 sm:items-end">
          <label className="flex items-center gap-2 text-sm font-medium" htmlFor="c-paid">
            <input
              id="c-paid"
              type="checkbox"
              className="size-4 accent-violet-700"
              checked={paid.paid}
              onChange={(e) => setPaid({ paid: e.target.checked, on: e.target.checked ? paid.on || todayIso() : '' })}
            />
            {pf.partners.length ? `Saldato a me da ${pf.who}` : 'Incassato'} <PrivateBadge />
          </label>
          {paid.paid && (
            <Field label="Data del saldo" htmlFor="c-paid-on">
              <DateInput id="c-paid-on" className="sm:w-full" value={paid.on} onChange={(v) => setPaid({ ...paid, on: v })} />
            </Field>
          )}
        </div>
      )}
      <Advanced defaultOpen={!!contract}>
        <Field label="Descrizione" htmlFor="c-desc">
          <Textarea id="c-desc" value={f.description} maxLength={10000} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
        <Field label="Condizioni concordate" htmlFor="c-terms">
          <Textarea id="c-terms" value={f.terms} maxLength={10000} onChange={(e) => setF({ ...f, terms: e.target.value })} />
        </Field>
      </Advanced>
    </FormDialog>
  )
}

/* ------------------------------------------------------------------ */
/* Voce mensile                                                        */
/* ------------------------------------------------------------------ */

export function MonthlyFormDialog({
  open,
  onOpenChange,
  item,
  defaultContractId,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  item?: MonthlyItem
  defaultContractId?: string
}) {
  const { isAdmin } = useSession()
  const { data, reload } = useData()
  const [resetKey, setResetKey] = useState(0)
  const current = item ? data?.monthly.find((m) => m.id === item.id) : undefined
  const currentPrivate = item ? data?.monthlyPrivate.get(item.id) : undefined
  const { base, stale } = useBaseVersion(open, current, resetKey)
  const privBase = useBaseVersion(open && isAdmin, currentPrivate, resetKey)

  const [f, setF] = useState({
    contract_id: '',
    description: '',
    start_date: '',
    renewal_day: '',
    end_date: '',
    status: 'attivo' as MonthlyStatus,
    notes: '',
  })
  const [amountCreact, setAmountCreact] = useState(amountState(null))
  const [amountMine, setAmountMine] = useState(amountState(null))
  const [amountClient, setAmountClient] = useState(amountState(null))
  const mainName = useMainPartnerName()
  const monthlyContract = data?.contracts.find((c) => c.id === f.contract_id)
  const monthlyWho = isAdmin && monthlyContract ? amountWho(data?.partners, partnerIds(monthlyContract)) : mainName

  useEffect(() => {
    if (!open) return
    const m = current
    const start = m?.start_date ?? todayIso()
    setF({
      contract_id: m?.contract_id ?? defaultContractId ?? '',
      description: m?.description ?? '',
      start_date: start,
      renewal_day: String(m?.renewal_day ?? parseIso(start).d),
      end_date: m?.end_date ?? '',
      status: m?.status ?? 'attivo',
      notes: m?.notes ?? '',
    })
    setAmountCreact(amountState(m?.amount_creact ?? null))
    setAmountMine(amountState(currentPrivate?.monthly_mine ?? null))
    setAmountClient(amountState(m?.monthly_client ?? null))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, resetKey])

  const contracts = useMemo(() => {
    const clients = new Map(data?.clients.map((c) => [c.id, c.name]))
    return (data?.contracts ?? []).map((c) => ({ id: c.id, label: `${c.code} – ${c.title} (${clients.get(c.client_id) ?? ''})` }))
  }, [data])

  const day = Number(f.renewal_day)
  const dayInvalid = !Number.isInteger(day) || day < 1 || day > 31
  const datesInvalid = f.end_date !== '' && f.start_date !== '' && f.end_date < f.start_date
  const endMissing = f.status === 'terminato' && f.end_date === ''
  const valid =
    !endMissing &&
    f.contract_id !== '' &&
    f.description.trim() !== '' &&
    f.start_date !== '' &&
    !dayInvalid &&
    !datesInvalid &&
    amountsValid(amountCreact, amountMine, amountClient)

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={item ? 'Modifica voce mensile' : 'Nuova voce mensile'}
      submitLabel={item ? 'Salva modifiche' : 'Crea voce'}
      canSubmit={valid}
      stale={stale || privBase.stale}
      onReload={() => void reload().then(() => setResetKey((k) => k + 1))}
      onSubmit={async () => {
        const values = {
          contract_id: f.contract_id,
          description: f.description.trim(),
          start_date: f.start_date,
          renewal_day: day,
          end_date: f.end_date || null,
          status: f.status,
          notes: nn(f.notes),
          amount_creact: amountCreact.value,
          monthly_client: amountClient.value,
        }
        const priv = { monthly_mine: amountMine.value ?? null }
        if (item && base !== undefined) {
          await updateRow('monthly_items', item.id, base, values)
          if (isAdmin && priv.monthly_mine !== (currentPrivate?.monthly_mine ?? null)) {
            await updatePrivate('monthly_private', item.id, privBase.base, priv)
          }
          toast.success('Voce mensile aggiornata')
        } else {
          const id = await insertRow('monthly_items', values)
          if (isAdmin && priv.monthly_mine !== null) await updatePrivate('monthly_private', id, undefined, priv)
          toast.success('Voce mensile creata')
        }
        await reload()
      }}
    >
      <Field label="Contratto" htmlFor="m-contract" required>
        <NativeSelect id="m-contract" value={f.contract_id} onChange={(e) => setF({ ...f, contract_id: e.target.value })}>
          <option value="">Seleziona un contratto…</option>
          {contracts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Descrizione del servizio" htmlFor="m-desc" required>
        <Input id="m-desc" value={f.description} maxLength={500} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Stato" htmlFor="m-status" hint="Terminato: il canone non continua più dopo la data di fine.">
          <NativeSelect
            id="m-status"
            value={f.status}
            onChange={(e) => {
              const status = e.target.value as MonthlyStatus
              setF({ ...f, status, end_date: status === 'terminato' && !f.end_date ? todayIso() : f.end_date })
            }}
          >
            {Object.entries(MONTHLY_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field
          label="Giorno di rinnovo"
          htmlFor="m-day"
          required
          error={dayInvalid ? 'Inserisci un giorno da 1 a 31' : null}
          hint="Nei mesi più corti la scadenza cade l’ultimo giorno del mese."
        >
          <Input
            id="m-day"
            type="number"
            min={1}
            max={31}
            inputMode="numeric"
            value={f.renewal_day}
            aria-invalid={dayInvalid || undefined}
            onChange={(e) => setF({ ...f, renewal_day: e.target.value })}
          />
        </Field>
        <Field label="Data di inizio" htmlFor="m-start" required>
          <DateInput id="m-start" className="sm:w-full" value={f.start_date} onChange={(v) => setF({ ...f, start_date: v })} />
        </Field>
        <Field
          label="Data di fine"
          htmlFor="m-end"
          hint={f.status === 'terminato' ? 'Ultimo mese in cui il canone è dovuto.' : 'Facoltativa.'}
          error={datesInvalid ? 'La fine precede l’inizio' : endMissing ? 'Indica quando è terminato' : null}
        >
          <DateInput id="m-end" className="sm:w-full" value={f.end_date} onChange={(v) => setF({ ...f, end_date: v })} />
        </Field>
      </div>
      <div className={isAdmin ? 'grid gap-4 sm:grid-cols-3' : 'grid gap-4 sm:grid-cols-2'}>
        <AmountInput id="m-client" label="Canone mensile cliente" state={amountClient} onChange={setAmountClient} />
        <AmountInput id="m-creact" label={`Quota mensile ${monthlyWho}`} state={amountCreact} onChange={setAmountCreact} />
        {isAdmin && <AmountInput id="m-mine" label="Quota mensile mia" state={amountMine} onChange={setAmountMine} isPrivate />}
        <SplitHint
          total={amountClient}
          partner={amountCreact}
          mine={isAdmin ? amountMine : undefined}
          who={monthlyWho}
          onUseMine={(v) => setAmountMine(amountState(v))}
          onUsePartner={(v) => setAmountCreact(amountState(v))}
        />
      </div>
      <Field label="Note" htmlFor="m-notes">
        <Textarea id="m-notes" value={f.notes} maxLength={5000} onChange={(e) => setF({ ...f, notes: e.target.value })} />
      </Field>
    </FormDialog>
  )
}
