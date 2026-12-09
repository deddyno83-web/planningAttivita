import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { loadDataset } from '@/lib/api'
import { friendlyError } from '@/lib/errors'
import type { Dataset, Role } from '@/lib/types'

interface DataContextValue {
  data: Dataset | null
  loading: boolean
  error: string | null
  reload: () => Promise<void>
}

const DataContext = createContext<DataContextValue | null>(null)

export function DataProvider({ role, children }: { role: Role; children: ReactNode }) {
  const [data, setData] = useState<Dataset | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setData(await loadDataset(role))
      setError(null)
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [role])

  useEffect(() => {
    void reload()
  }, [reload])

  // ricarica quando la finestra torna in primo piano (dati dell'altro utente)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void reload()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [reload])

  return <DataContext.Provider value={{ data, loading, error, reload }}>{children}</DataContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useData() {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData fuori da DataProvider')
  return ctx
}
