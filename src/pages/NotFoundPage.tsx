import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/common'

export function NotFoundPage() {
  return (
    <EmptyState
      title="Pagina non trovata"
      description="L'indirizzo non corrisponde a nessuna pagina o l'elemento non esiste più."
      action={
        <Button asChild>
          <Link to="/">Torna alla dashboard</Link>
        </Button>
      }
    />
  )
}
