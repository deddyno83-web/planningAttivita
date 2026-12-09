import { useCallback, useEffect, useState } from 'react'
import { Navigate } from 'react-router'
import { toast } from 'sonner'
import { ExternalLink, Pencil, Plus, Trash2, UserPlus } from 'lucide-react'
import { useSession } from '@/auth/AuthProvider'
import { useData } from '@/hooks/DataProvider'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, NativeSelect } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ConfirmDialog } from '@/components/ui/alert-dialog'
import { ErrorState, Explain, Field, LoadingState, PageHeader } from '@/components/common'
import { adminDeletePartner, adminListUsers, adminRemoveUser, adminSavePartner, adminSaveUser } from '@/lib/api'
import { friendlyError } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'
import type { AppUser, Partner } from '@/lib/types'

const GOOGLE_TEST_USERS = 'https://console.cloud.google.com/auth/audience'
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function UsersPage() {
  const { isAdmin } = useSession()
  if (!isAdmin) return <Navigate to="/" replace />
  return (
    <>
      <PageHeader
        title="Utenti e collaboratori"
        description="Chi può entrare nel gestionale e con chi condividi clienti, preventivi e contratti."
      />
      <PartnersCard />
      <UsersCard />
    </>
  )
}

/* ------------------------------------------------------------------ */
/* Collaboratori                                                       */
/* ------------------------------------------------------------------ */

function PartnersCard() {
  const { data, reload } = useData()
  const [editing, setEditing] = useState<Partner | 'new' | null>(null)
  const [toDelete, setToDelete] = useState<Partner | null>(null)
  const count = (id: string) =>
    (data?.clients.filter((c) => c.partner_id === id).length ?? 0) +
    (data?.quotes.filter((c) => c.partner_id === id).length ?? 0) +
    (data?.contracts.filter((c) => c.partner_id === id).length ?? 0)

  return (
    <Card className="mb-6">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>Collaboratori</CardTitle>
        <Button size="sm" onClick={() => setEditing('new')}>
          <Plus /> Nuovo collaboratore
        </Button>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <ul className="divide-y rounded-md border">
          {(data?.partners ?? []).map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
              <span className="font-medium">{p.name}</span>
              {p.is_default && <Badge tone="info">predefinito</Badge>}
              <span className="text-xs text-muted-foreground">{count(p.id)} record</span>
              <span className="ml-auto flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => setEditing(p)} aria-label={`Rinomina ${p.name}`}>
                  <Pencil />
                </Button>
                {!p.is_default && (
                  <Button variant="ghost" size="sm" onClick={() => setToDelete(p)} aria-label={`Elimina ${p.name}`}>
                    <Trash2 />
                  </Button>
                )}
              </span>
            </li>
          ))}
          <li className="flex items-center gap-2 px-3 py-2.5 text-muted-foreground">
            <span className="font-medium text-foreground">Solo mio</span>
            <span className="text-xs">record visibili solo a te: si sceglie nel modulo di cliente, preventivo o contratto</span>
          </li>
        </ul>
        <Explain label="Come funziona">
          Ogni cliente, preventivo e contratto è condiviso con un collaboratore oppure è “Solo mio”. Gli utenti di un collaboratore vedono e
          modificano solo i suoi record (con voci mensili, note e allegati), mai i tuoi importi personali. Il predefinito viene proposto nei nuovi
          record.
        </Explain>
      </CardContent>
      <PartnerDialog
        partner={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null)
          void reload()
        }}
      />
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Eliminare ${toDelete?.name ?? ''}?`}
        description="Si può eliminare solo un collaboratore senza utenti e senza record collegati."
        confirmLabel="Elimina"
        destructive
        onConfirm={async () => {
          try {
            await adminDeletePartner(toDelete!.id)
            toast.success('Collaboratore eliminato')
            setToDelete(null)
            await reload()
          } catch (e) {
            toast.error(friendlyError(e))
          }
        }}
      />
    </Card>
  )
}

function PartnerDialog({ partner, onClose, onSaved }: { partner: Partner | 'new' | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (partner) setName(partner === 'new' ? '' : partner.name)
  }, [partner])
  return (
    <Dialog open={!!partner} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            try {
              await adminSavePartner(partner === 'new' || !partner ? null : partner.id, name.trim())
              toast.success('Collaboratore salvato')
              onSaved()
            } catch (err) {
              toast.error(friendlyError(err))
            } finally {
              setBusy(false)
            }
          }}
          className="grid gap-4"
        >
          <DialogHeader>
            <DialogTitle>{partner === 'new' ? 'Nuovo collaboratore' : 'Rinomina collaboratore'}</DialogTitle>
            <DialogDescription>Un’azienda o una persona con cui lavori, come Creact.</DialogDescription>
          </DialogHeader>
          <Field label="Nome" htmlFor="p-name" required>
            <Input id="p-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Annulla
            </Button>
            <Button type="submit" disabled={busy || name.trim() === ''}>
              Salva
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ------------------------------------------------------------------ */
/* Utenti                                                              */
/* ------------------------------------------------------------------ */

function UsersCard() {
  const { data } = useData()
  const [users, setUsers] = useState<AppUser[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<AppUser | 'new' | null>(null)
  const [toRemove, setToRemove] = useState<AppUser | null>(null)

  const load = useCallback(async () => {
    try {
      setUsers(await adminListUsers())
      setError(null)
    } catch (e) {
      setError(friendlyError(e))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const partnerName = (id: string | null) => data?.partners.find((p) => p.id === id)?.name ?? '—'

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>Utenti che possono entrare</CardTitle>
        <Button size="sm" onClick={() => setEditing('new')} >
          <UserPlus /> Aggiungi utente
        </Button>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        {error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : !users ? (
          <LoadingState rows={3} />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Nome</TH>
                <TH>Account Google</TH>
                <TH>Collaboratore</TH>
                <TH className="hidden md:table-cell">Ultimo accesso</TH>
                <TH>
                  <span className="sr-only">Azioni</span>
                </TH>
              </tr>
            </THead>
            <TBody>
              {users.map((u) => (
                <TR key={u.email}>
                  <TD className="font-medium">{u.display_name}</TD>
                  <TD className="break-all">{u.email}</TD>
                  <TD>{u.role === 'admin' ? <Badge tone="info">Amministratore</Badge> : partnerName(u.partner_id)}</TD>
                  <TD className="hidden md:table-cell tabular">
                    {u.last_sign_in_at ? formatDateTime(u.last_sign_in_at) : <span className="text-muted-foreground">mai entrato</span>}
                  </TD>
                  <TD className="text-right">
                    {u.role !== 'admin' && (
                      <span className="inline-flex gap-1">
                        <Button variant="ghost" size="sm" onClick={() => setEditing(u)} aria-label={`Modifica ${u.display_name}`}>
                          <Pencil />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setToRemove(u)} aria-label={`Rimuovi ${u.display_name}`}>
                          <Trash2 />
                        </Button>
                      </span>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <div className="rounded-md border border-amber-200 bg-amber-50/70 p-3 text-amber-900">
          <p className="font-medium">Un passo in più su Google, finché l’app è “in test”</p>
          <p className="mt-1">
            Dopo averlo aggiunto qui, inserisci lo stesso indirizzo anche tra gli <strong>Utenti di prova</strong> del progetto Google Cloud
            “planning-attivita-creact” (Pubblico › Utenti di prova › Add users). Senza questo passo Google blocca l’accesso.
          </p>
          <a href={GOOGLE_TEST_USERS} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 font-medium underline">
            Apri Google Cloud <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        </div>
      </CardContent>
      <UserDialog
        user={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null)
          void load()
        }}
      />
      <ConfirmDialog
        open={!!toRemove}
        onOpenChange={(o) => !o && setToRemove(null)}
        title={`Togliere l’accesso a ${toRemove?.display_name ?? ''}?`}
        description="Non potrà più entrare né vedere alcun dato. Note e modifiche fatte da questo utente restano."
        confirmLabel="Togli accesso"
        destructive
        onConfirm={async () => {
          try {
            await adminRemoveUser(toRemove!.email)
            toast.success('Accesso tolto')
            setToRemove(null)
            await load()
          } catch (e) {
            toast.error(friendlyError(e))
          }
        }}
      />
    </Card>
  )
}

const NEW_PARTNER = '__new'

function UserDialog({ user, onClose, onSaved }: { user: AppUser | 'new' | null; onClose: () => void; onSaved: () => void }) {
  const { data, reload } = useData()
  const [f, setF] = useState({ email: '', name: '', partner: '', partnerName: '' })
  const [busy, setBusy] = useState(false)
  const isNew = user === 'new'
  useEffect(() => {
    if (!user) return
    setF(
      user === 'new'
        ? { email: '', name: '', partner: NEW_PARTNER, partnerName: '' }
        : { email: user.email, name: user.display_name, partner: user.partner_id ?? NEW_PARTNER, partnerName: '' },
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user])
  const emailOk = EMAIL_RE.test(f.email.trim())
  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            try {
              const partnerId =
                f.partner === NEW_PARTNER ? await adminSavePartner(null, (f.partnerName || f.name).trim()) : f.partner
              await adminSaveUser(f.email.trim(), f.name.trim(), partnerId)
              await reload()
              toast.success(isNew ? 'Utente aggiunto' : 'Utente aggiornato')
              onSaved()
            } catch (err) {
              toast.error(friendlyError(err))
            } finally {
              setBusy(false)
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{isNew ? 'Aggiungi utente' : 'Modifica utente'}</DialogTitle>
            <DialogDescription>
              Entrerà con “Accedi con Google” e vedrà solo i record condivisi con il suo collaboratore. Un collaboratore nuovo parte vuoto: non vede
              nulla di Creact né di altri.
            </DialogDescription>
          </DialogHeader>
          <Field label="Indirizzo Google (Gmail o Google Workspace)" htmlFor="u-email" required error={f.email && !emailOk ? 'Indirizzo non valido' : null}>
            <Input
              id="u-email"
              type="email"
              value={f.email}
              disabled={!isNew}
              maxLength={200}
              onChange={(e) => setF({ ...f, email: e.target.value })}
              autoFocus={isNew}
            />
          </Field>
          <Field label="Nome da mostrare" htmlFor="u-name" required>
            <Input id="u-name" value={f.name} maxLength={100} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field
            label="Collaboratore"
            htmlFor="u-partner"
            required
            hint={
              f.partner === NEW_PARTNER
                ? 'Separato da tutti gli altri: vedrà solo ciò che condividerai con lui.'
                : 'Vedrà tutti i record di questo collaboratore, come i suoi colleghi.'
            }
          >
            <NativeSelect id="u-partner" value={f.partner} onChange={(e) => setF({ ...f, partner: e.target.value })}>
              <option value={NEW_PARTNER}>Nuovo collaboratore separato</option>
              {(data?.partners ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  Collega di {p.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {f.partner === NEW_PARTNER && (
            <Field label="Nome del collaboratore (azienda o persona)" htmlFor="u-pname" hint="Se vuoto uso il nome dell’utente.">
              <Input id="u-pname" value={f.partnerName} maxLength={100} placeholder={f.name} onChange={(e) => setF({ ...f, partnerName: e.target.value })} />
            </Field>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Annulla
            </Button>
            <Button type="submit" disabled={busy || !emailOk || f.name.trim() === '' || !f.partner}>
              Salva
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
