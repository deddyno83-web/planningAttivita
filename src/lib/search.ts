/** Ricerca testuale semplice, senza distinzione di maiuscole e accenti. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
}

export function matches(query: string, ...fields: Array<string | null | undefined>): boolean {
  const q = normalizeText(query.trim())
  if (!q) return true
  const hay = normalizeText(fields.filter(Boolean).join(' '))
  return q.split(/\s+/).every((t) => hay.includes(t))
}
