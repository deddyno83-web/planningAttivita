import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { ArrowLeft, ArrowRightLeft, Copy, FileSignature, Pencil, Trash2 } from 'lucide-react'
import { useData } from '@/hooks/DataProvider'
import { useSession } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/alert-dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PartnerBadge, whoFor } from '@/components/Partners'
import { ErrorState, LoadingState, Money, PageHeader, PrivateBadge, QuoteStatusBadge } from '@/components/common'
import { QuoteFormDialog } from '@/components/forms'
import { ActivityPanel, AttachmentsPanel, NotesPanel } from '@/components/RecordPanels'
import { adminDelete, convertQuote, duplicateQuote } from '@/lib/api'
import { friendlyError } from '@/lib/errors'
import { formatDate, formatDateTime } from '@/lib/format'
import { NotFoundPage } from './NotFoundPage'

export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm">{children}</dd>
    </div>
  )
}

export function LongText({ value }: { value: string | null }) {
  return value ? <p className="whitespace-pre-wrap">{value}</p> : <span className="text-muted-foreground">—</span>
}

export function QuoteDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data, loading, error, reload } = useData()
  const { isAdmin, memberName } = useSession()
  const [editing, setEditing] = useState(false)
  const [confirm, setConfirm] = useState<null | 'convert' | 'duplicate' | 'delete'>(null)
  const [busy, setBusy] = useState(false)
  const [withContract, setWithContract] = useState(false)

  if (error) return <ErrorState message={error} onRetry={reload} />
  if (loading && !data) return <LoadingState />
  const quote = data?.quotes.find((q) => q.id === id)
  if (!data || !quote) return <NotFoundPage />

  const client = data.clients.find((c) => c.id === quote.client_id)
  const who = whoFor(data.partners, isAdmin, quote)
  const contract = data.contracts.find((c) => c.quote_id === quote.id)
  const priv = data.quotePrivate.get(quote.id)
  const canConvert = quote.status === 'accettato' && !contract

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      toast.error(friendlyError(e))
      await reload()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Link to="/preventivi" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Preventivi
      </Link>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            <span>{quote.title}</span>
            <QuoteStatusBadge status={quote.status} />
            <PartnerBadge of={quote} />
          </span>
        }
        description={
          <>
            <span className="font-mono">{quote.code}</span> · creato il {formatDate(quote.created_at)} · ultima modifica{' '}
            {formatDateTime(quote.updated_at)} di {memberName(quote.updated_by)}
          </>
        }
        actions={
          <>
            {contract ? (
              <Button asChild>
                <Link to={`/contratti/${contract.id}`}>
                  <FileSignature /> Vai al contratto {contract.code}
                </Link>
              </Button>
            ) : (
              <Button
                disabled={!canConvert || busy}
                onClick={() => setConfirm('convert')}
                title={canConvert ? undefined : 'Disponibile quando il preventivo è nello stato “Accettato”'}
              >
                <ArrowRightLeft /> Converti in contratto
              </Button>
            )}
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil /> Modifica
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => setConfirm('duplicate')}>
              <Copy /> Duplica
            </Button>
            {isAdmin && (
              <Button variant="outline" disabled={busy} onClick={() => setConfirm('delete')}>
                <Trash2 /> Elimina
              </Button>
            )}
          </>
        }
      />
      {!canConvert && !contract && (
        <p className="-mt-3 mb-6 text-sm text-muted-foreground">
          Per creare il contratto, imposta lo stato su “Accettato” (Modifica) e poi usa “Converti in contratto”.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-3 *:min-w-0">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Dettagli</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-2">
                <Detail label="Cliente">
                  {client ? (
                    <Link className="text-primary hover:underline" to={`/clienti/${client.id}`}>
                      {client.name}
                    </Link>
                  ) : (
                    '—'
                  )}
                </Detail>
                <Detail label="Autore">{memberName(quote.created_by)}</Detail>
                <div className="sm:col-span-2">
                  <Detail label="Descrizione">
                    <LongText value={quote.description} />
                  </Detail>
                </div>
                <div className="sm:col-span-2">
                  <Detail label="Idea o proposta progettuale">
                    <LongText value={quote.proposal} />
                  </Detail>
                </div>
                <div className="sm:col-span-2">
                  <Detail label="Condizioni o costi mensili proposti">
                    <LongText value={quote.monthly_terms} />
                  </Detail>
                </div>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5">
              <Tabs defaultValue="note">
                <TabsList>
                  <TabsTrigger value="note">Note</TabsTrigger>
                  <TabsTrigger value="allegati">Allegati</TabsTrigger>
                  <TabsTrigger value="cronologia">Cronologia</TabsTrigger>
                </TabsList>
                <TabsContent value="note">
                  <NotesPanel parent={{ kind: 'quote', id: quote.id }} />
                </TabsContent>
                <TabsContent value="allegati">
                  <AttachmentsPanel parent={{ kind: 'quote', id: quote.id }} />
                </TabsContent>
                <TabsContent value="cronologia">
                  <ActivityPanel entity="quotes" id={quote.id} />
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Importi {who}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-3">
                <Detail label="Totale chiesto al cliente">
                  <Money value={quote.amount_client} />
                </Detail>
                <Detail label={`Quota ${who}`}>
                  <Money value={quote.amount_creact} className="text-lg font-semibold" />
                </Detail>
                <Detail label="Canone mensile cliente">
                  <Money value={quote.proposed_monthly_client} />
                </Detail>
                <Detail label={`Canone mensile ${who}`}>
                  <Money value={quote.proposed_monthly_creact} />
                </Detail>
              </dl>
            </CardContent>
          </Card>
          {isAdmin && (
            <Card className="border-violet-200">
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle>Importi miei</CardTitle>
                <PrivateBadge />
              </CardHeader>
              <CardContent>
                <dl className="grid gap-3">
                  <Detail label="Preventivato">
                    <Money value={priv?.amount_mine ?? null} className="text-lg font-semibold" />
                  </Detail>
                  <Detail label="Canone mensile proposto">
                    <Money value={priv?.proposed_monthly_mine ?? null} />
                  </Detail>
                </dl>
                <p className="mt-3 text-xs text-muted-foreground">Visibili solo a te. Valori indipendenti da quelli {who}.</p>
              </CardContent>
            </Card>
          )}
          {quote.proposed_monthly_creact !== null || quote.monthly_terms ? (
            <p className="text-xs text-muted-foreground">
              I costi mensili proposti non entrano nei totali: alla conversione diventano una voce mensile attiva del contratto. Senza canoni, il contratto nasce già chiuso (una tantum).
            </p>
          ) : null}
        </div>
      </div>

      <QuoteFormDialog open={editing} onOpenChange={setEditing} quote={quote} />

      <ConfirmDialog
        open={confirm === 'convert'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Convertire in contratto/sviluppo?"
        description={
          <>
            Verrà creato un contratto collegato a {quote.code}. Gli importi concordati saranno precompilati con quelli preventivati (modificabili),
            gli importi finali resteranno non definiti e il preventivo originale non verrà modificato. Note e allegati restano sul preventivo e saranno
            consultabili dal contratto.
          </>
        }
        confirmLabel="Converti"
        onConfirm={() => {
          setConfirm(null)
          void run(async () => {
            const cid = await convertQuote(quote.id)
            toast.success('Contratto creato')
            await reload()
            void navigate(`/contratti/${cid}`)
          })
        }}
      />
      <ConfirmDialog
        open={confirm === 'duplicate'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Duplicare il preventivo?"
        description="Verrà creata una nuova bozza con gli stessi dati e importi. Note, allegati e cronologia non vengono copiati."
        confirmLabel="Duplica"
        onConfirm={() => {
          setConfirm(null)
          void run(async () => {
            const nid = await duplicateQuote(quote.id)
            toast.success('Bozza duplicata')
            await reload()
            void navigate(`/preventivi/${nid}`)
          })
        }}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Eliminare il preventivo?"
        description="Verranno eliminati anche note, allegati e importi del preventivo. L'operazione è definitiva: in alternativa puoi impostare lo stato “Archiviato”."
        confirmLabel="Elimina definitivamente"
        destructive
        onConfirm={() => {
          setConfirm(null)
          void run(async () => {
            await adminDelete('quote', quote.id, withContract)
            toast.success('Preventivo eliminato')
            await reload()
            void navigate('/preventivi')
          })
        }}
      >
        {contract && (
          <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-4" checked={withContract} onChange={(e) => setWithContract(e.target.checked)} />
            <span>
              Elimina anche il contratto <span className="font-mono">{contract.code}</span> nato da questo preventivo, con voci mensili, note e
              allegati. Se non spunti, il contratto resta e perde solo il collegamento al preventivo.
            </span>
          </label>
        )}
      </ConfirmDialog>
    </>
  )
}
