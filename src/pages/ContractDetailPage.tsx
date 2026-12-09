import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react'
import { useData } from '@/hooks/DataProvider'
import { useSession } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/alert-dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { PartnerBadge, partnerIds, whoFor } from '@/components/Partners'
import { ContractStatusBadge, ErrorState, LoadingState, Money, MonthlyStatusBadge, PageHeader, PrivateBadge } from '@/components/common'
import { ContractFormDialog, MonthlyFormDialog } from '@/components/forms'
import { ActivityPanel, AttachmentsPanel, NotesPanel } from '@/components/RecordPanels'
import { adminDelete } from '@/lib/api'
import { InstallmentsButton } from '@/components/Installments'
import { friendlyError } from '@/lib/errors'
import { Badge } from '@/components/ui/badge'
import { formatDate, formatDateTime } from '@/lib/format'
import { nextRenewal } from '@/lib/renewals'
import { todayIso } from '@/lib/dates'
import type { MonthlyItem } from '@/lib/types'
import { Detail, LongText } from './QuoteDetailPage'
import { NotFoundPage } from './NotFoundPage'

export function ContractDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data, loading, error, reload } = useData()
  const { isAdmin, memberName } = useSession()
  const [editing, setEditing] = useState(false)
  const [monthlyDialog, setMonthlyDialog] = useState<{ item?: MonthlyItem } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [monthlyToDelete, setMonthlyToDelete] = useState<MonthlyItem | null>(null)

  if (error) return <ErrorState message={error} onRetry={reload} />
  if (loading && !data) return <LoadingState />
  const contract = data?.contracts.find((c) => c.id === id)
  if (!data || !contract) return <NotFoundPage />
  const who = whoFor(data.partners, isAdmin, contract)

  const client = data.clients.find((c) => c.id === contract.client_id)
  const quote = contract.quote_id ? data.quotes.find((q) => q.id === contract.quote_id) : undefined
  const priv = data.contractPrivate.get(contract.id)
  const quotePriv = quote ? data.quotePrivate.get(quote.id) : undefined
  const monthly = data.monthly.filter((m) => m.contract_id === contract.id)
  const today = todayIso()

  return (
    <>
      <Link to="/contratti" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Contratti/Sviluppi
      </Link>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            <span>{contract.title}</span>
            <ContractStatusBadge status={contract.status} />
            <PartnerBadge of={contract} />
          </span>
        }
        description={
          <>
            <span className="font-mono">{contract.code}</span> · ultima modifica {formatDateTime(contract.updated_at)} di{' '}
            {memberName(contract.updated_by)}
          </>
        }
        actions={
          <>
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil /> Modifica
            </Button>
            {isAdmin && (
              <Button variant="outline" onClick={() => setConfirmDelete(true)}>
                <Trash2 /> Elimina
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3 *:min-w-0">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Dettagli</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-3">
                <Detail label="Cliente">
                  {client ? (
                    <Link className="text-primary hover:underline" to={`/clienti/${client.id}`}>
                      {client.name}
                    </Link>
                  ) : (
                    '—'
                  )}
                </Detail>
                <Detail label="Preventivo di origine">
                  {quote ? (
                    <Link className="text-primary hover:underline" to={`/preventivi/${quote.id}`}>
                      {quote.code}
                    </Link>
                  ) : (
                    'Creato manualmente'
                  )}
                </Detail>
                <Detail label="Data accettazione">{formatDate(contract.accepted_on)}</Detail>
                <Detail label="Data inizio">{formatDate(contract.start_date)}</Detail>
                <Detail label="Data fine">{formatDate(contract.end_date)}</Detail>
                <div className="sm:col-span-3">
                  <Detail label="Descrizione">
                    <LongText value={contract.description} />
                  </Detail>
                </div>
                <div className="sm:col-span-3">
                  <Detail label="Condizioni concordate">
                    <LongText value={contract.terms} />
                  </Detail>
                </div>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Voci mensili ({monthly.length})</CardTitle>
              <Button size="sm" variant="outline" onClick={() => setMonthlyDialog({})}>
                <Plus /> Aggiungi
              </Button>
            </CardHeader>
            <CardContent className="px-0">
              {monthly.length === 0 ? (
                <p className="px-5 text-sm text-muted-foreground">Nessuna voce mensile: contratto una tantum.</p>
              ) : (
                <Table>
                  <THead>
                    <tr>
                      <TH>Servizio</TH>
                      <TH>Stato</TH>
                      <TH>Prossima scadenza</TH>
                      <TH className="text-right">{who}/mese</TH>
                      {isAdmin && <TH className="text-right">Mio/mese</TH>}
                      {isAdmin && <TH>Rate a me</TH>}
                      <TH>
                        <span className="sr-only">Azioni</span>
                      </TH>
                    </tr>
                  </THead>
                  <TBody>
                    {monthly.map((m) => (
                      <TR key={m.id}>
                        <TD>{m.description}</TD>
                        <TD>
                          <MonthlyStatusBadge status={m.status} />
                        </TD>
                        <TD className="tabular">{m.status === 'terminato' ? '—' : formatDate(nextRenewal(m, today))}</TD>
                        <TD className="text-right">
                          <Money value={m.amount_creact} />
                        </TD>
                        {isAdmin && (
                          <TD className="text-right">
                            <Money value={data.monthlyPrivate.get(m.id)?.monthly_mine ?? null} />
                          </TD>
                        )}
                        {isAdmin && (
                          <TD>
                            <InstallmentsButton item={m} />
                          </TD>
                        )}
                        <TD className="text-right whitespace-nowrap">
                          <Button variant="ghost" size="sm" onClick={() => setMonthlyDialog({ item: m })} aria-label={`Modifica ${m.description}`}>
                            <Pencil />
                          </Button>
                          {isAdmin && (
                            <Button variant="ghost" size="sm" onClick={() => setMonthlyToDelete(m)} aria-label={`Elimina ${m.description}`}>
                              <Trash2 />
                            </Button>
                          )}
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-5">
              <Tabs defaultValue="note">
                <TabsList className="flex-wrap h-auto">
                  <TabsTrigger value="note">Note</TabsTrigger>
                  <TabsTrigger value="allegati">Allegati</TabsTrigger>
                  {quote && <TabsTrigger value="origine">Dal preventivo</TabsTrigger>}
                  <TabsTrigger value="cronologia">Cronologia</TabsTrigger>
                </TabsList>
                <TabsContent value="note">
                  <NotesPanel parent={{ kind: 'contract', id: contract.id }} />
                </TabsContent>
                <TabsContent value="allegati">
                  <AttachmentsPanel parent={{ kind: 'contract', id: contract.id }} />
                </TabsContent>
                {quote && (
                  <TabsContent value="origine" className="space-y-6">
                    <p className="text-sm text-muted-foreground">
                      Note e allegati del preventivo{' '}
                      <Link className="text-primary hover:underline" to={`/preventivi/${quote.id}`}>
                        {quote.code}
                      </Link>{' '}
                      (consultazione: per aggiungerne apri il preventivo).
                    </p>
                    <section aria-label="Note del preventivo">
                      <h3 className="mb-2 text-sm font-semibold">Note</h3>
                      <NotesPanel parent={{ kind: 'quote', id: quote.id }} readOnly />
                    </section>
                    <section aria-label="Allegati del preventivo">
                      <h3 className="mb-2 text-sm font-semibold">Allegati</h3>
                      <AttachmentsPanel parent={{ kind: 'quote', id: quote.id }} readOnly />
                    </section>
                  </TabsContent>
                )}
                <TabsContent value="cronologia">
                  <ActivityPanel entity="contracts" id={contract.id} />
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
                {quote && (
                  <Detail label="Preventivato (originale)">
                    <Money value={quote.amount_creact} />
                  </Detail>
                )}
                <Detail label="Totale concordato cliente">
                  <Money value={contract.agreed_client} />
                </Detail>
                {contract.final_client !== null && (
                  <Detail label="Totale finale cliente">
                    <Money value={contract.final_client} />
                  </Detail>
                )}
                <Detail label={`Quota concordata ${who}`}>
                  <Money value={contract.agreed_creact} className="text-lg font-semibold" />
                </Detail>
                <Detail label="Finale">
                  <Money value={contract.final_creact} className="text-lg font-semibold" />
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
                  {quote && (
                    <Detail label="Preventivato (originale)">
                      <Money value={quotePriv?.amount_mine ?? null} />
                    </Detail>
                  )}
                  <Detail label="Concordato">
                    <Money value={priv?.agreed_mine ?? null} className="text-lg font-semibold" />
                  </Detail>
                  <Detail label="Finale">
                    <Money value={priv?.final_mine ?? null} className="text-lg font-semibold" />
                  </Detail>
                  <Detail label={partnerIds(contract).length ? `Saldato a me da ${who}` : 'Incassato'}>
                    {priv?.paid_mine ? (
                      <Badge tone="success">Sì · {formatDate(priv.paid_mine_on)}</Badge>
                    ) : (
                      <Badge tone="warning">Non ancora</Badge>
                    )}
                  </Detail>
                </dl>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <ContractFormDialog open={editing} onOpenChange={setEditing} contract={contract} />
      <MonthlyFormDialog
        open={!!monthlyDialog}
        onOpenChange={(o) => !o && setMonthlyDialog(null)}
        item={monthlyDialog?.item}
        defaultContractId={contract.id}
      />
      <ConfirmDialog
        open={monthlyToDelete !== null}
        onOpenChange={(o) => !o && setMonthlyToDelete(null)}
        title="Eliminare la voce mensile?"
        description={`“${monthlyToDelete?.description ?? ''}” verrà eliminata con i suoi importi. Se è una tantum e non ci sono altre voci, il contratto resta senza mensili. L'operazione è definitiva.`}
        confirmLabel="Elimina"
        destructive
        onConfirm={() => {
          const m = monthlyToDelete
          setMonthlyToDelete(null)
          if (!m) return
          void adminDelete('monthly', m.id)
            .then(async () => {
              toast.success('Voce mensile eliminata')
              await reload()
            })
            .catch((e) => toast.error(friendlyError(e)))
        }}
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Eliminare il contratto?"
        description={`Verranno eliminati anche ${monthly.length > 0 ? `le ${monthly.length} voci mensili, ` : ''}note, allegati e importi del contratto. Il preventivo di origine resta invariato. L'operazione è definitiva.`}
        confirmLabel="Elimina definitivamente"
        destructive
        onConfirm={() =>
          void adminDelete('contract', contract.id)
            .then(async () => {
              toast.success('Contratto eliminato')
              await reload()
              void navigate('/contratti')
            })
            .catch((e) => toast.error(friendlyError(e)))
        }
      />
    </>
  )
}
