import { useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import { Brand } from '@/components/AppLayout'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-gradient-to-b from-teal-50 to-background p-4">
      <Card className="w-full max-w-sm p-8">{children}</Card>
    </main>
  )
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.7V6.6H1.4a12 12 0 0 0 0 10.9l4-3.1z" />
      <path fill="#EA4335" d="M12 4.8c1.7 0 3.3.6 4.5 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8z" />
    </svg>
  )
}

export function LoginPage({ error }: { error?: string }) {
  const { signIn } = useAuth()
  const [busy, setBusy] = useState(false)
  return (
    <Shell>
      <Brand />
      <h1 className="mt-6 text-xl font-semibold">Accedi</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Area riservata alla collaborazione tra l'amministratore e Creact. L'accesso è consentito solo agli account Google autorizzati.
      </p>
      {error && (
        <p role="alert" className="mt-4 rounded-md bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </p>
      )}
      <Button
        className="mt-6 w-full"
        size="lg"
        variant="outline"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          void signIn().finally(() => setBusy(false))
        }}
      >
        <GoogleIcon /> {busy ? 'Reindirizzamento…' : 'Accedi con Google'}
      </Button>
    </Shell>
  )
}

export function UnauthorizedPage({ email }: { email: string }) {
  const { signOut } = useAuth()
  return (
    <Shell>
      <ShieldAlert className="size-8 text-rose-600" aria-hidden="true" />
      <h1 className="mt-4 text-xl font-semibold">Accesso non autorizzato</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        L'account <strong className="text-foreground">{email || 'Google'}</strong> non è abilitato. Esci e accedi con l'account autorizzato,
        oppure chiedi all'amministratore di abilitarlo.
      </p>
      <Button className="mt-6 w-full" onClick={() => void signOut()}>
        Esci e cambia account
      </Button>
    </Shell>
  )
}

export function FullPageMessage({ title, description, retry }: { title: string; description?: string; retry?: boolean }) {
  return (
    <Shell>
      <Brand />
      <p className="mt-6 font-medium" role="status">
        {title}
      </p>
      {description && <p className="mt-2 text-sm text-muted-foreground">{description}</p>}
      {retry && (
        <Button className="mt-6 w-full" variant="outline" onClick={() => window.location.reload()}>
          Riprova
        </Button>
      )}
    </Shell>
  )
}

export function ConfigMissingPage() {
  return (
    <Shell>
      <Brand />
      <h1 className="mt-6 text-lg font-semibold">Configurazione mancante</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Imposta <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> (file <code>.env.local</code> in locale, variabili del
        repository in produzione). Vedi il README.
      </p>
    </Shell>
  )
}
