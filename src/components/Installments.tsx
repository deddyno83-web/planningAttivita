import { useState } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, Undo2 } from 'lucide-react'
import { useData } from '@/hooks/DataProvider'
import { Button } from './ui/button'
import { Badge } from './ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog'
import { Money, PrivateBadge } from './common'
import { markInstallmentPaid, unmarkInstallmentPaid } from '@/lib/api'
import { todayIso } from '@/lib/dates'
import { friendlyError } from '@/lib/errors'
import { formatDate } from '@/lib/format'
import { itemInstallments, type Installment } from '@/lib/installments'
import type { MonthlyItem } from '@/lib/types'
import { cn } from '@/lib/utils'

/** Segna/annulla il saldo di una rata e ricarica i dati. */
export function useInstallmentActions() {
  const { reload } = useData()
  const [busy, setBusy] = useState<string | null>(null)
  const act = async (i: Installment, paid: boolean) => {
    const key = `${i.item.id}:${i.due}`
    setBusy(key)
    try {
      if (paid) await markInstallmentPaid(i.item.id, i.due, todayIso(), i.amount)
      else await unmarkInstallmentPaid(i.item.id, i.due)
      toast.success(paid ? `Rata del ${formatDate(i.due)} segnata saldata` : `Rata del ${formatDate(i.due)} di nuovo da saldare`)
      await reload()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setBusy(null)
    }
  }
  const actAll = async (list: Installment[]) => {
    setBusy('all')
    try {
      for (const i of list) await markInstallmentPaid(i.item.id, i.due, todayIso(), i.amount)
      toast.success(`${list.length} rate segnate saldate`)
      await reload()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setBusy(null)
    }
  }
  return { busy, act, actAll, isBusy: (i: Installment) => busy === 'all' || busy === `${i.item.id}:${i.due}` }
}

/** Pulsante compatto: "2 rate da saldare" / "Rate in regola", apre l'elenco. Solo admin. */
export function InstallmentsButton({ item }: { item: MonthlyItem }) {
  const { data } = useData()
  const [open, setOpen] = useState(false)
  if (!data) return null
  const list = itemInstallments(data, item, todayIso())
  const open_ = list.filter((i) => i.state === 'da_saldare').length
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Badge tone={open_ > 0 ? 'warning' : 'success'} className="cursor-pointer">
          {open_ > 0 ? `${open_} ${open_ === 1 ? 'rata' : 'rate'} da saldare` : 'Rate in regola'}
        </Badge>
      </button>
      <InstallmentsDialog item={item} open={open} onOpenChange={setOpen} />
    </>
  )
}

export function InstallmentsDialog({ item, open, onOpenChange }: { item: MonthlyItem; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { data } = useData()
  const { act, actAll, busy, isBusy } = useInstallmentActions()
  const [showPaid, setShowPaid] = useState(false)
  if (!data) return null
  const list = itemInstallments(data, item, todayIso())
  const due = list.filter((i) => i.state === 'da_saldare')
  const next = list.find((i) => i.state === 'prossima')
  const paid = list.filter((i) => i.state === 'saldata').reverse()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            Rate: {item.description} <PrivateBadge />
          </DialogTitle>
          <DialogDescription>
            Ogni scadenza è una rata con la tua quota. Resta da saldare finché non la segni: quelle saldate passano nello storico.
          </DialogDescription>
        </DialogHeader>

        <section>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Da saldare ({due.length})</h3>
            {due.length > 1 && (
              <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void actAll(due)}>
                <CheckCircle2 /> Segna tutte saldate
              </Button>
            )}
          </div>
          {due.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nessuna rata scaduta da saldare.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {due.map((i) => (
                <Row key={i.due} i={i}>
                  <Button size="sm" variant="outline" disabled={isBusy(i)} onClick={() => void act(i, true)}>
                    <CheckCircle2 /> Saldata oggi
                  </Button>
                </Row>
              ))}
            </ul>
          )}
        </section>

        {next && (
          <section>
            <h3 className="mb-2 text-sm font-semibold">Prossima scadenza</h3>
            <ul className="rounded-lg border">
              <Row i={next}>
                <Badge tone="info">in arrivo</Badge>
              </Row>
            </ul>
          </section>
        )}

        <section>
          <button type="button" className="text-sm font-semibold text-primary hover:underline" onClick={() => setShowPaid((s) => !s)} aria-expanded={showPaid}>
            {showPaid ? 'Nascondi' : 'Mostra'} lo storico delle rate saldate ({paid.length})
          </button>
          {showPaid && paid.length > 0 && (
            <ul className="mt-2 divide-y rounded-lg border">
              {paid.map((i) => (
                <Row key={i.due} i={i} muted>
                  <span className="text-xs text-muted-foreground">saldata il {formatDate(i.paidOn)}</span>
                  <Button size="sm" variant="ghost" disabled={isBusy(i)} onClick={() => void act(i, false)} aria-label={`Annulla il saldo del ${formatDate(i.due)}`}>
                    <Undo2 />
                  </Button>
                </Row>
              ))}
            </ul>
          )}
        </section>
      </DialogContent>
    </Dialog>
  )
}

function Row({ i, muted, children }: { i: Installment; muted?: boolean; children: React.ReactNode }) {
  return (
    <li className={cn('flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm', muted && 'text-muted-foreground')}>
      <span className="tabular">
        Scadenza {formatDate(i.due)} · <Money value={i.amount} className="font-medium" />
      </span>
      <span className="flex items-center gap-2">{children}</span>
    </li>
  )
}
