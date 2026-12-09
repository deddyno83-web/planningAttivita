import type * as React from 'react'
import { Tabs as P } from 'radix-ui'
import { cn } from '@/lib/utils'

export const Tabs = P.Root
export function TabsList({ className, ...props }: React.ComponentPropsWithoutRef<typeof P.List>) {
  return <P.List className={cn('inline-flex h-9 items-center gap-1 rounded-lg bg-muted p-1 text-muted-foreground', className)} {...props} />
}
export function TabsTrigger({ className, ...props }: React.ComponentPropsWithoutRef<typeof P.Trigger>) {
  return (
    <P.Trigger
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1 text-sm font-medium whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm',
        className,
      )}
      {...props}
    />
  )
}
export function TabsContent({ className, ...props }: React.ComponentPropsWithoutRef<typeof P.Content>) {
  return <P.Content className={cn('mt-4 focus-visible:outline-none', className)} {...props} />
}
