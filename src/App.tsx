import { createHashRouter, RouterProvider } from 'react-router'
import { Toaster } from 'sonner'
import { AuthProvider, useAuth } from './auth/AuthProvider'
import { DataProvider } from './hooks/DataProvider'
import { AppLayout } from './components/AppLayout'
import { isConfigured } from './lib/supabase'
import { LoginPage, UnauthorizedPage, ConfigMissingPage, FullPageMessage } from './pages/AuthPages'
import { DashboardPage } from './pages/DashboardPage'
import { ClientsPage } from './pages/ClientsPage'
import { ClientDetailPage } from './pages/ClientDetailPage'
import { QuotesPage } from './pages/QuotesPage'
import { QuoteDetailPage } from './pages/QuoteDetailPage'
import { ContractsPage } from './pages/ContractsPage'
import { ContractDetailPage } from './pages/ContractDetailPage'
import { MonthlyPage } from './pages/MonthlyPage'
import { ReportPage } from './pages/ReportPage'
import { LedgerPage } from './pages/LedgerPage'
import { OptionsPage } from './pages/OptionsPage'
import { UsersPage } from './pages/UsersPage'
import { NotFoundPage } from './pages/NotFoundPage'

// Routing con hash (#/preventivi): funziona con refresh e link diretti anche
// pubblicando su GitHub Pages sotto /nome-repository/, senza regole server.
const router = createHashRouter([
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'clienti', element: <ClientsPage /> },
      { path: 'clienti/:id', element: <ClientDetailPage /> },
      { path: 'preventivi', element: <QuotesPage /> },
      { path: 'preventivi/:id', element: <QuoteDetailPage /> },
      { path: 'contratti', element: <ContractsPage /> },
      { path: 'contratti/:id', element: <ContractDetailPage /> },
      { path: 'mensili', element: <MonthlyPage /> },
      { path: 'report', element: <ReportPage /> },
      { path: 'conti', element: <LedgerPage /> },
      { path: 'opzioni', element: <OptionsPage /> },
      { path: 'utenti', element: <UsersPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])

function Gate() {
  const { state } = useAuth()
  switch (state.status) {
    case 'loading':
      return <FullPageMessage title="Caricamento…" />
    case 'signed_out':
      return <LoginPage error={state.error} />
    case 'unauthorized':
      return <UnauthorizedPage email={state.email} />
    case 'error':
      return <FullPageMessage title="Impossibile verificare l'accesso" description={state.message} retry />
    case 'ready':
      return (
        <DataProvider role={state.role}>
          <RouterProvider router={router} />
        </DataProvider>
      )
  }
}

export function App() {
  if (!isConfigured) return <ConfigMissingPage />
  return (
    <AuthProvider>
      <Gate />
      <Toaster richColors position="top-right" closeButton />
    </AuthProvider>
  )
}
