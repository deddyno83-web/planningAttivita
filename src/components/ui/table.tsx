import { useLayoutEffect, useRef } from 'react'
import type * as React from 'react'
import { cn } from '@/lib/utils'

/**
 * Tabella. Su telefono (sotto 640px) ogni riga diventa una scheda: le colonne
 * si impilano con il nome della colonna a sinistra, così non serve scorrere di lato.
 * `stack={false}` mantiene la tabella classica anche su telefono.
 */
export function Table({ className, stack = true, ...props }: React.TableHTMLAttributes<HTMLTableElement> & { stack?: boolean }) {
  const ref = useRef<HTMLTableElement>(null)
  useLayoutEffect(() => {
    const t = ref.current
    if (!stack || !t) return
    const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent?.trim() ?? '')
    t.querySelectorAll('tbody tr').forEach((tr) => {
      ;[...tr.children].forEach((td, i) => {
        const label = heads[i] ?? ''
        if (td.getAttribute('data-label') !== label) td.setAttribute('data-label', label)
      })
    })
  })
  return (
    <div className={cn('relative w-full overflow-x-auto', stack && 'table-stack')}>
      <table ref={ref} className={cn('w-full caption-bottom text-sm', className)} {...props} />
    </div>
  )
}
export function THead(props: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className="border-b bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground" {...props} />
}
export function TBody(props: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className="divide-y" {...props} />
}
export function TR({ className, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn('transition-colors hover:bg-muted/40', className)} {...props} />
}
export function TH({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return <th scope="col" className={cn('h-10 px-3 font-medium whitespace-nowrap', className)} {...props} />
}
export function TD({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('px-3 py-2.5 align-middle', className)} {...props} />
}
