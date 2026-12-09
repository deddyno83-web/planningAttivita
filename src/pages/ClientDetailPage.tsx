import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react'
import { useData } from '@/hooks/DataProvider'
import { useSession } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/alert-dialog'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { PartnerBadge } from '@/components/Partners'
import {
  ContractStatusBadge,
  ErrorState,
  LoadingState,
  Money,
  MonthlyStatusBadge,
  PageHeader,
  QuoteStatusBadge,
} from '@/components/common'
import { ClientFormDialog, ContractFormDialog, QuoteFormDialog } from '@/components/forms'
import { ActivityPanel } from '@/components/RecordPanels'
import { adminDelete } from '@/lib/api'
import { friendlyError } from '@/lib/errors'
import { formatDate, formatDateTime } from '@/lib/format'
import { nextRenewal } from '@/lib/renewals'
import { todayIso } from '@/lib/dates'
import { NotFoundPage } from './NotFoundPage'

export function ClientDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data, loading, error, reload } = useData()
  const { isAdmin, memberName } = useSession()
  const [editing, setEditing] = useState(false)
  const [newQuote, setNewQuote] = useState(false)
  const [newContract, setNewContract] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  if (error) return <ErrorState message={error} onRetry={reload} />
  if (loading && !data) return <LoadingState />
  const client = data?.clients.find((c) => c.id === id)
  if (!data || !client) return <NotFoundPage />

  const quotes = data.quotes.filter((q) => q.client_id === client.id)
  const contracts = data.contracts.filter((c) => c.client_id === client.id)
  const contractIds = new Set(contracts.map((c) => c.id))
  const monthly = data.monthly.filter((m) => contractIds.has(m.contract_id))
  const today = todayIso()

  return (
    <>
      <Link to="/clienti" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Clienti
      </Link>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            <span>{client.name}</span>
            <PartnerBadge partnerId={client.partner_id} />
          </span>
        }
        description={`Ultima modifica: ${formatDateTime(client.updated_at)} · ${memberName(client.updated_by)}`}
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
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Anagrafica</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm">
              {[
                ['Referente', client.contact_name],
                ['Email', client.email],
                ['Telefono', client.phone],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="break-words">{v || '—'}</dd>
                </div>
              ))}
              <div>
                <dt className="text-muted-foreground">Note</dt>
                <dd className="whitespace-pre-wrap">{client.notes || '—'}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Preventivi ({quotes.length})</CardTitle>
              <Button size="sm" variant="outline" onClick={() => setNewQuote(true)}>
                <Plus /> Nuovo
              </Button>
            </CardHeader>
            <CardContent className="px-0">
              {quotes.length === 0 ? (
                <p className="px-5 text-sm text-muted-foreground">Nessun preventivo.</p>
              ) : (
                <Table>
                  <THead>
                    <tr>
                      <TH>Codice</TH>
                      <TH>Titolo</TH>
                      <TH>Stato</TH>
                      <TH className="text-right">Creact</TH>
                      {isAdmin && <TH className="text-right">Mio</TH>}
                    </tr>
                  </THead>
                  <TBody>
                    {quotes.map((q) => (
                      <TR key={q.id}>
                        <TD>
                          <Link className="font-medium text-primary hover:underline" to={`/preventivi/${q.id}`}>
                            {q.code}
                          </Link>
                        </TD>
                        <TD>{q.title}</TD>
                        <TD>
                          <QuoteStatusBadge status={q.status} />
                        </TD>
                        <TD className="text-right">
                          <Money value={q.amount_creact} />
                        </TD>
                        {isAdmin && (
                          <TD className="text-right">
                            <Money value={data.quotePrivate.get(q.id)?.amount_mine ?? null} />
                          </TD>
                        )}
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Contratti/Sviluppi ({contracts.length})</CardTitle>
              <Button size="sm" variant="outline" onClick={() => setNewContract(true)}>
                <Plus /> Nuovo
              </Button>
            </CardHeader>
            <CardContent className="px-0">
              {contracts.length === 0 ? (
                <p className="px-5 text-sm text-muted-foreground">Nessun contratto.</p>
              ) : (
                <Table>
                  <THead>
                    <tr>
                      <TH>Codice</TH>
                      <TH>Titolo</TH>
                      <TH>Stato</TH>
                      <TH className="text-right">Concordato Creact</TH>
                      {isAdmin && <TH className="text-right">Concordato mio</TH>}
                    </tr>
                  </THead>
                  <TBody>
                    {contracts.map((c) => (
                      <TR key={c.id}>
                        <TD>
                          <Link className="font-medium text-primary hover:underline" to={`/contratti/${c.id}`}>
                            {c.code}
                          </Link>
                        </TD>
                        <TD>{c.title}</TD>
                        <TD>
                          <ContractStatusBadge status={c.status} />
                        </TD>
                        <TD className="text-right">
                          <Money value={c.agreed_creact} />
                        </TD>
                        {isAdmin && (
                          <TD className="text-right">
                            <Money value={data.contractPrivate.get(c.id)?.agreed_mine ?? null} />
                          </TD>
                        )}
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Costi mensili ({monthly.length})</CardTitle>
            </CardHeader>
            <CardContent className="px-0">
              {monthly.length === 0 ? (
                <p className="px-5 text-sm text-muted-foreground">Nessuna voce mensile. Si aggiungono dalla scheda del contratto.</p>
              ) : (
                <Table>
                  <THead>
                    <tr>
                      <TH>Servizio</TH>
                      <TH>Stato</TH>
                      <TH>Prossima scadenza</TH>
                      <TH className="text-right">Creact/mese</TH>
                      {isAdmin && <TH className="text-right">Mio/mese</TH>}
                    </tr>
                  </THead>
                  <TBody>
                    {monthly.map((m) => (
                      <TR key={m.id}>
                        <TD>{m.description}</TD>
                        <TD>
                          <MonthlyStatusBadge status={m.status} />
                        </TD>
                        <TD>{m.status === 'terminato' ? '—' : formatDate(nextRenewal(m, today))}</TD>
                        <TD className="text-right">
                          <Money value={m.amount_creact} />
                        </TD>
                        {isAdmin && (
                          <TD className="text-right">
                            <Money value={data.monthlyPrivate.get(m.id)?.monthly_mine ?? null} />
                          </TD>
                        )}
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Cronologia</CardTitle>
            </CardHeader>
            <CardContent>
              <ActivityPanel entity="clients" id={client.id} />
            </CardContent>
          </Card>
        </div>
      </div>

      <ClientFormDialog open={editing} onOpenChange={setEditing} client={client} />
      <QuoteFormDialog
        open={newQuote}
        onOpenChange={setNewQuote}
        defaultClientId={client.id}
        onSaved={(qid) => void navigate(`/preventivi/${qid}`)}
      />
      <ContractFormDialog
        open={newContract}
        onOpenChange={setNewContract}
        defaultClientId={client.id}
        onSaved={(cid) => void navigate(`/contratti/${cid}`)}
      />
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Eliminare il cliente?"
        description={
          quotes.length + contracts.length > 0
            ? `Verranno eliminati anche ${quotes.length} preventivi e ${contracts.length} contratti del cliente, con voci mensili, note e allegati. L'operazione è definitiva.`
            : "L'operazione è definitiva."
        }
        confirmLabel="Elimina definitivamente"
        destructive
        onConfirm={() =>
          void adminDelete('client', client.id)
            .then(async () => {
              toast.success('Cliente eliminato')
              await reload()
              void navigate('/clienti')
            })
            .catch((e) => toast.error(friendlyError(e)))
        }
      />
    </>
  )
}
