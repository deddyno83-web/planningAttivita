import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { NavLink, Outlet, useLocation } from 'react-router'
import { BarChart3, Building2, Scale, Settings, CalendarClock, FileSignature, FileText, LayoutDashboard, LogOut, Menu, Users, X } from 'lucide-react'
import { useSession } from '@/auth/AuthProvider'
import { useData } from '@/hooks/DataProvider'
import { Button } from './ui/button'
import { cn } from '@/lib/utils'

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/clienti', label: 'Clienti', icon: Building2 },
  { to: '/preventivi', label: 'Preventivi', icon: FileText },
  { to: '/contratti', label: 'Contratti/Sviluppi', icon: FileSignature },
  { to: '/mensili', label: 'Costi mensili', icon: CalendarClock },
  { to: '/report', label: 'Il mio report', icon: BarChart3, adminOnly: true },
  { to: '/conti', label: 'Conti con Creact', icon: Scale, adminOnly: true },
  { to: '/utenti', label: 'Utenti e collaboratori', icon: Users, adminOnly: true },
  { to: '/opzioni', label: 'Opzioni e backup', icon: Settings, adminOnly: true },
]

/** Backup automatico: alla prima apertura del giorno, sui dispositivi dove è attivo. */
let autoBackupStarted = false
function useDailyBackup() {
  const { isAdmin } = useSession()
  useEffect(() => {
    if (!isAdmin) return
    const t = window.setTimeout(async () => {
      if (autoBackupStarted) return
      autoBackupStarted = true
      const { autoBackupDueToday, downloadBackup, markAutoBackupDone } = await import('@/lib/backupApp')
      if (!autoBackupDueToday()) return
      try {
        const r = await downloadBackup()
        markAutoBackupDone()
        toast.success(`Backup del giorno scaricato${r.failed ? ` (${r.failed} allegati non scaricati)` : ''}`, {
          description: 'Lo trovi nella cartella Download. Puoi disattivarlo in Opzioni e backup.',
        })
      } catch {
        toast.error('Backup automatico non riuscito: riprova da Opzioni e backup.')
      }
    }, 4000)
    return () => window.clearTimeout(t)
  }, [isAdmin])
}

function NavItems({ onNavigate }: { onNavigate?: () => void }) {
  const { isAdmin } = useSession()
  return (
    <ul className="space-y-1">
      {NAV.filter((n) => isAdmin || !('adminOnly' in n)).map(({ to, label, icon: Icon, end }) => (
        <li key={to}>
          <NavLink
            to={to}
            end={end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isActive ? 'bg-secondary text-secondary-foreground' : 'text-slate-600 hover:bg-muted hover:text-foreground',
              )
            }
          >
            <Icon className="size-4" aria-hidden="true" />
            {label}
          </NavLink>
        </li>
      ))}
    </ul>
  )
}

function UserBox() {
  const { session, role, signOut } = useSession()
  const { data } = useData()
  const partner = data?.partners[0]?.name
  return (
    <div className="border-t p-3">
      <p className="truncate text-sm font-medium" title={session.user.email ?? ''}>
        {session.user.email}
      </p>
      <p className="text-xs text-muted-foreground">{role === 'admin' ? 'Amministratore' : partner ? `Collaboratore ${partner}` : 'Collaboratore'}</p>
      <Button variant="ghost" size="sm" className="mt-2 w-full justify-start" onClick={() => void signOut()}>
        <LogOut /> Esci
      </Button>
    </div>
  )
}

export function AppLayout() {
  const [open, setOpen] = useState(false)
  const location = useLocation()
  const { loading, data } = useData()
  useDailyBackup()

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <a
        href="#contenuto"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('contenuto')?.focus()
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-card focus:px-3 focus:py-2 focus:shadow"
      >
        Vai al contenuto
      </a>

      {/* Barra superiore mobile */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-card px-4 md:hidden">
        <Brand />
        <Button
          variant="ghost"
          size="icon"
          aria-label={open ? 'Chiudi menu' : 'Apri menu'}
          aria-expanded={open}
          aria-controls="menu-mobile"
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X /> : <Menu />}
        </Button>
      </header>
      {open && (
        <nav id="menu-mobile" aria-label="Menu principale" className="fixed inset-x-0 top-14 z-30 border-b bg-card p-3 shadow-lg md:hidden">
          <NavItems onNavigate={() => setOpen(false)} />
          <UserBox />
        </nav>
      )}

      {/* Barra laterale desktop */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r bg-card md:flex">
        <div className="flex h-16 items-center px-5">
          <Brand />
        </div>
        <nav aria-label="Menu principale" className="flex-1 overflow-y-auto px-3">
          <NavItems />
        </nav>
        <UserBox />
      </aside>

      <main id="contenuto" tabIndex={-1} className="min-w-0 px-4 py-6 focus:outline-none sm:px-6 lg:px-10" key={location.pathname}>
        {loading && data && (
          <div className="fixed right-4 top-16 z-20 rounded-full bg-card px-3 py-1 text-xs text-muted-foreground shadow md:top-4" role="status">
            Aggiornamento…
          </div>
        )}
        <div className="mx-auto max-w-6xl">
          <Outlet />
        </div>
      </main>
    </div>
  )
}

export function Brand() {
  return (
    <span className="flex items-center gap-2 font-semibold tracking-tight">
      <span className="grid size-7 place-items-center rounded-lg bg-primary text-xs font-bold text-white" aria-hidden="true">
        C
      </span>
      Gestionale Creact
    </span>
  )
}
