import type { ReactNode } from 'react'
import { Card } from './ui/card'
import { Explain, Money, PrivateBadge } from './common'
import type { AmountSum } from '@/lib/money'
import { useKpiPartnerLabel } from './Partners'

function Side({ label, sum, isPrivate }: { label: string; sum: AmountSum; isPrivate?: boolean }) {
  return (
    <div className={isPrivate ? 'rounded-lg bg-violet-50/60 p-2.5' : 'rounded-lg bg-muted/60 p-2.5'}>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{label}</span>
        {isPrivate && <PrivateBadge />}
      </div>
      <Money value={sum.total} className="mt-1 block text-lg font-semibold" />
      {sum.missing > 0 && (
        <p className="text-xs text-amber-700">
          {sum.missing} {sum.missing === 1 ? 'importo non definito escluso' : 'importi non definiti esclusi'}
        </p>
      )}
    </div>
  )
}

export function KpiCard({
  title,
  count,
  countLabel,
  creact,
  mine,
  badge,
  explain,
  footer,
}: {
  title: string
  count?: number
  countLabel?: string
  creact: AmountSum
  mine: AmountSum | null
  badge?: ReactNode
  explain: ReactNode
  footer?: ReactNode
}) {
  const partnerLabel = useKpiPartnerLabel()
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
        {badge}
      </div>
      {count !== undefined && (
        <p className="text-2xl font-semibold tabular">
          {count} <span className="text-sm font-normal text-muted-foreground">{countLabel}</span>
        </p>
      )}
      <div className={mine ? 'grid grid-cols-1 gap-2 sm:grid-cols-2' : 'grid gap-2'}>
        <Side label={partnerLabel} sum={creact} />
        {mine && <Side label="Mio" sum={mine} isPrivate />}
      </div>
      {footer}
      <Explain>{explain}</Explain>
    </Card>
  )
}
