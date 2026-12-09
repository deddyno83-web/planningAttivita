/** Errore di modifica concorrente: il record è cambiato dopo il caricamento. */
export class ConflictError extends Error {
  constructor() {
    super(
      'Il record è stato modificato da un altro utente (o non è più disponibile) dopo che lo hai aperto. Ricarica i dati prima di salvare: le tue modifiche non sono state salvate.',
    )
    this.name = 'ConflictError'
  }
}

interface PgLikeError {
  code?: string
  message?: string
  details?: string
  status?: number
}

/** Messaggio leggibile in italiano, senza esporre dettagli interni. */
export function friendlyError(err: unknown): string {
  if (err instanceof ConflictError) return err.message
  const e = (err ?? {}) as PgLikeError
  const msg = e.message ?? ''
  if (/Failed to fetch|NetworkError|fetch failed/i.test(msg)) {
    return 'Connessione non disponibile. Controlla la rete e riprova.'
  }
  switch (e.code) {
    case '42501':
      return 'Operazione non consentita per il tuo account.'
    case '23505':
      return /convertito/.test(msg) ? msg : 'Esiste già un elemento con questi dati.'
    case '23503':
      return 'Impossibile completare: ci sono elementi collegati (es. preventivi o contratti del cliente).'
    case '23514':
      return 'Alcuni valori non sono validi. Controlla i campi e riprova.'
    case 'P0001':
    case 'P0002':
      return msg
    case 'PGRST301':
    case 'PGRST303':
      return 'Sessione scaduta: accedi di nuovo.'
  }
  if (e.status === 413 || /exceeded the maximum allowed size|too large/i.test(msg)) {
    return 'File troppo grande.'
  }
  if (/mime type|invalid_mime_type/i.test(msg)) return 'Tipo di file non ammesso.'
  if (err instanceof Error && err.message) return err.message
  return 'Si è verificato un errore imprevisto. Riprova.'
}
