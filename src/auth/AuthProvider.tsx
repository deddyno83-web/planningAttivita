import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, oauthRedirectUrl } from '@/lib/supabase'
import { fetchMembers, fetchRole } from '@/lib/api'
import { friendlyError } from '@/lib/errors'
import { forgetGoogleToken } from '@/lib/google'
import type { Member, Role } from '@/lib/types'

type AuthState =
  | { status: 'loading' }
  | { status: 'signed_out'; error?: string }
  | { status: 'unauthorized'; email: string }
  | { status: 'error'; message: string }
  | { status: 'ready'; session: Session; role: Role; members: Member[] }

interface AuthContextValue {
  state: AuthState
  signIn: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

function readOAuthError(): string | undefined {
  const params = new URLSearchParams(window.location.search)
  const desc = params.get('error_description')
  if (!desc) return undefined
  // pulizia dell'URL dopo un errore di login
  window.history.replaceState(null, '', window.location.pathname + window.location.hash)
  return /not authorized|non è autorizzato|signups|hook/i.test(desc)
    ? 'Questo account Google non è autorizzato ad accedere.'
    : 'Accesso con Google non riuscito. Riprova.'
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })

  const resolve = useCallback(async (session: Session | null) => {
    if (!session) {
      setState({ status: 'signed_out', error: readOAuthError() })
      return
    }
    // rimuove ?code=... dall'indirizzo dopo lo scambio PKCE
    if (window.location.search.includes('code=')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.hash)
    }
    try {
      const role = await fetchRole()
      if (!role) {
        setState({ status: 'unauthorized', email: session.user.email ?? '' })
        return
      }
      const members = await fetchMembers()
      setState({ status: 'ready', session, role, members })
    } catch (e) {
      setState({ status: 'error', message: friendlyError(e) })
    }
  }, [])

  useEffect(() => {
    let lastUser: string | null | undefined
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const uid = session?.user.id ?? null
      // Evita ricaricamenti ad ogni refresh del token.
      if (event === 'TOKEN_REFRESHED' && uid === lastUser) {
        setState((s) => (s.status === 'ready' && session ? { ...s, session } : s))
        return
      }
      if (uid === lastUser && event !== 'INITIAL_SESSION') return
      lastUser = uid
      // fuori dal callback per evitare deadlock del client auth
      setTimeout(() => void resolve(session), 0)
    })
    return () => data.subscription.unsubscribe()
  }, [resolve])

  const signIn = useCallback(async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: oauthRedirectUrl(),
        queryParams: { prompt: 'select_account' },
      },
    })
    if (error) setState({ status: 'signed_out', error: friendlyError(error) })
  }, [])

  const signOut = useCallback(async () => {
    forgetGoogleToken()
    await supabase.auth.signOut()
    setState({ status: 'signed_out' })
  }, [])

  const value = useMemo(() => ({ state, signIn, signOut }), [state, signIn, signOut])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth fuori da AuthProvider')
  return ctx
}

/** Da usare solo nelle pagine protette (stato "ready"). */
// eslint-disable-next-line react-refresh/only-export-components
export function useSession() {
  const { state, signOut } = useAuth()
  if (state.status !== 'ready') throw new Error('Sessione non pronta')
  const isAdmin = state.role === 'admin'
  const memberName = (id: string | null | undefined) =>
    state.members.find((m) => m.user_id === id)?.display_name ?? 'Utente'
  return { ...state, isAdmin, memberName, signOut, userId: state.session.user.id }
}
