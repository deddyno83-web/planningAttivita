import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Download, Plus, Search } from 'lucide-react'
import { useData } from '@/hooks/DataProvider'
import { useSession } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card } from '@/components/ui/card'
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table'
import { EmptyState, ErrorState, LoadingState, PageHeader } from '@/components/common'
import { ClientFormDialog } from '@/components/forms'
import { downloadXlsx } from '@/lib/exportXlsx'
import { todayIso } from '@/lib/dates'
import { friendlyError } from '@/lib/errors'
import { matches } from '@/lib/search'
import { PartnerBadge, PartnerFilter, matchesPartner } from '@/components/Partners'

export function ClientsPage() {
  const { data, loading, error, reload } = useData()
  const { role, members } = useSession()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [partner, setPartner] = useState('')
  const [creating, setCreating] = useState(false)

  const rows = useMemo(() => {
    if (!data) return []
    return data.clients
      .filter((c) => matchesPartner(partner, c.partner_id) && matches(q, c.name, c.contact_name, c.email, c.phone))
      .map((c) => ({
        c,
        quotes: data.quotes.filter((x) => x.client_id === c.id).length,
        contracts: data.contracts.filter((x) => x.client_id === c.id).length,
      }))
  }, [data, q, partner])

  return (
    <>
      <PageHeader
        title="Clienti"
        description="Anagrafica condivisa."
        actions={
          <>
            <Button
              variant="outline"
              disabled={!data || rows.length === 0}
              onClick={() =>
                data &&
                void downloadXlsx('clienti', { ...data, clients: rows.map((r) => r.c) }, {
                  role,
                  members,
                  today: todayIso(),
                  sheets: ['clienti'],
                }).catch((e) => toast.error(friendlyError(e)))
              }
            >
              <Download /> Esporta Excel
            </Button>
            <Button onClick={() => setCreating(true)}>
              <Plus /> Nuovo cliente
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="relative max-w-sm flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input className="pl-9" placeholder="Cerca per nome, referente, email…" aria-label="Cerca clienti" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <PartnerFilter value={partner} onChange={setPartner} />
      </div>
      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <LoadingState />
      ) : rows.length === 0 ? (
        <EmptyState
          title={q ? 'Nessun cliente corrisponde alla ricerca' : 'Nessun cliente'}
          description={q ? undefined : 'Aggiungi il primo cliente per iniziare a creare preventivi.'}
          action={!q && <Button onClick={() => setCreating(true)}>Nuovo cliente</Button>}
        />
      ) : (
        <Card>
          <Table>
            <THead>
              <tr>
                <TH>Nome</TH>
                <TH className="hidden md:table-cell">Referente</TH>
                <TH className="hidden lg:table-cell">Email</TH>
                <TH className="hidden lg:table-cell">Telefono</TH>
                <TH className="text-right">Preventivi</TH>
                <TH className="text-right">Contratti</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map(({ c, quotes, contracts }) => (
                <TR key={c.id}>
                  <TD>
                    <Link to={`/clienti/${c.id}`} className="font-medium text-primary hover:underline">
                      {c.name}
                    </Link>{' '}
                    <PartnerBadge partnerId={c.partner_id} hideDefault />
                  </TD>
                  <TD className="hidden md:table-cell">{c.contact_name ?? '—'}</TD>
                  <TD className="hidden lg:table-cell">{c.email ?? '—'}</TD>
                  <TD className="hidden lg:table-cell">{c.phone ?? '—'}</TD>
                  <TD className="text-right tabular">{quotes}</TD>
                  <TD className="text-right tabular">{contracts}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
      <ClientFormDialog open={creating} onOpenChange={setCreating} onSaved={(id) => void navigate(`/clienti/${id}`)} />
    </>
  )
}
