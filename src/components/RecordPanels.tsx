import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Download, Eye, FileIcon, History, Paperclip, Pencil, Trash2, Upload } from 'lucide-react'
import {
  ACCEPT_ATTR,
  addNote,
  attachmentUrl,
  deleteNote,
  listActivity,
  listAttachments,
  listNotes,
  removeAttachment,
  updateNote,
  uploadAttachment,
  validateFile,
} from '@/lib/api'
import { useSession } from '@/auth/AuthProvider'
import { friendlyError } from '@/lib/errors'
import { formatBytes, formatDateTime } from '@/lib/format'
import { ENTITY_LABELS, FIELD_LABELS } from '@/lib/labels'
import type { ActivityEntry, Attachment, Note, ParentRef } from '@/lib/types'
import { Button } from './ui/button'
import { Textarea } from './ui/input'
import { ConfirmDialog } from './ui/alert-dialog'
import { EmptyState, ErrorState, LoadingState } from './common'

function useLoader<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setData(await load())
      setError(null)
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [load])
  useEffect(() => {
    void reload()
  }, [reload])
  return { data, error, loading, reload }
}

/* ------------------------------ Note ------------------------------ */

export function NotesPanel({ parent, readOnly = false }: { parent: ParentRef; readOnly?: boolean }) {
  const { userId, memberName } = useSession()
  const { kind, id: parentId } = parent
  const load = useCallback(() => listNotes({ kind, id: parentId } as ParentRef), [kind, parentId])
  const { data, error, loading, reload } = useLoader(load)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState<{ note: Note; text: string } | null>(null)
  const [toDelete, setToDelete] = useState<Note | null>(null)

  const submit = async () => {
    if (!draft.trim()) return
    setSaving(true)
    try {
      await addNote(parent, draft.trim())
      setDraft('')
      toast.success('Nota aggiunta')
      await reload()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setSaving(false)
    }
  }

  const saveEdit = async () => {
    if (!editing || !editing.text.trim()) return
    setSaving(true)
    try {
      await updateNote(editing.note, editing.text.trim())
      setEditing(null)
      toast.success('Nota aggiornata')
      await reload()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setSaving(false)
    }
  }

  if (loading && !data) return <LoadingState rows={2} />
  if (error) return <ErrorState message={error} onRetry={reload} />

  return (
    <div className="space-y-4">
      {data && data.length === 0 && <p className="text-sm text-muted-foreground">Nessuna nota.</p>}
      <ol className="space-y-3">
        {data?.map((n) => (
          <li key={n.id} className="rounded-lg border bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                <strong className="font-medium text-foreground">{memberName(n.author_id)}</strong> · {formatDateTime(n.created_at)}
                {n.edited && <span title={`Modificata il ${formatDateTime(n.updated_at)}`}> · modificata</span>}
              </span>
              {!readOnly && n.author_id === userId && editing?.note.id !== n.id && (
                <span className="flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setEditing({ note: n, text: n.body })} aria-label="Modifica nota">
                    <Pencil />
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setToDelete(n)} aria-label="Elimina nota">
                    <Trash2 />
                  </Button>
                </span>
              )}
            </div>
            {editing?.note.id === n.id ? (
              <div className="mt-2 space-y-2">
                <Textarea
                  aria-label="Testo della nota"
                  value={editing.text}
                  onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                  maxLength={10000}
                />
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => void saveEdit()} disabled={saving}>
                    Salva
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setEditing(null)}>
                    Annulla
                  </Button>
                </div>
              </div>
            ) : (
              <p className="mt-1.5 whitespace-pre-wrap text-sm">{n.body}</p>
            )}
          </li>
        ))}
      </ol>
      {!readOnly && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <label htmlFor={`nota-${parent.id}`} className="text-sm font-medium">
            Nuova nota condivisa
          </label>
          <Textarea
            id={`nota-${parent.id}`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Scrivi una nota visibile a entrambi…"
            maxLength={10000}
          />
          <Button type="submit" size="sm" disabled={saving || !draft.trim()}>
            Aggiungi nota
          </Button>
        </form>
      )}
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Eliminare la nota?"
        description="La nota verrà eliminata definitivamente."
        confirmLabel="Elimina"
        destructive
        onConfirm={() => {
          const n = toDelete
          setToDelete(null)
          if (n)
            void deleteNote(n)
              .then(() => {
                toast.success('Nota eliminata')
                return reload()
              })
              .catch((e) => toast.error(friendlyError(e)))
        }}
      />
    </div>
  )
}

/* ---------------------------- Allegati ---------------------------- */

export function AttachmentsPanel({ parent, readOnly = false }: { parent: ParentRef; readOnly?: boolean }) {
  const { userId, isAdmin, memberName } = useSession()
  const { kind, id: parentId } = parent
  const load = useCallback(() => listAttachments({ kind, id: parentId } as ParentRef), [kind, parentId])
  const { data, error, loading, reload } = useLoader(load)
  const [uploading, setUploading] = useState(false)
  const [toDelete, setToDelete] = useState<Attachment | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const onFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setUploading(true)
    let ok = 0
    for (const file of Array.from(files)) {
      const problem = validateFile(file)
      if (problem) {
        toast.error(problem)
        continue
      }
      try {
        await uploadAttachment(parent, file)
        ok++
      } catch (e) {
        toast.error(`Caricamento di "${file.name}" non riuscito: ${friendlyError(e)}`)
      }
    }
    if (ok) toast.success(ok === 1 ? 'File caricato' : `${ok} file caricati`)
    setUploading(false)
    if (inputRef.current) inputRef.current.value = ''
    await reload()
  }

  const open = async (a: Attachment, download: boolean) => {
    try {
      const url = await attachmentUrl(a, download)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (e) {
      toast.error(friendlyError(e))
    }
  }

  if (loading && !data) return <LoadingState rows={2} />
  if (error) return <ErrorState message={error} onRetry={reload} />

  return (
    <div className="space-y-4">
      {!readOnly && (
        <div className="flex flex-col gap-2 rounded-lg border border-dashed p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">
            PDF, immagini (JPG, PNG, WebP, GIF), Word, Excel, PowerPoint, ODT/ODS, TXT. Massimo 10 MB per file. I file sono privati e si aprono
            con link temporanei.
          </p>
          <input
            ref={inputRef}
            id={`file-${parent.id}`}
            type="file"
            multiple
            accept={ACCEPT_ATTR}
            className="sr-only"
            onChange={(e) => void onFiles(e.target.files)}
          />
          <Button variant="outline" size="sm" disabled={uploading} onClick={() => inputRef.current?.click()}>
            <Upload /> {uploading ? 'Caricamento…' : 'Carica file'}
          </Button>
        </div>
      )}
      {data && data.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nessun allegato.</p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {data?.map((a) => (
            <li key={a.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <FileIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{a.file_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatBytes(a.size_bytes)} · {memberName(a.uploaded_by)} · {formatDateTime(a.created_at)}
                  </p>
                </div>
              </div>
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => void open(a, false)} aria-label={`Apri ${a.file_name}`}>
                  <Eye />
                </Button>
                <Button variant="ghost" size="sm" onClick={() => void open(a, true)} aria-label={`Scarica ${a.file_name}`}>
                  <Download />
                </Button>
                {!readOnly && (a.uploaded_by === userId || isAdmin) && (
                  <Button variant="ghost" size="sm" onClick={() => setToDelete(a)} aria-label={`Rimuovi ${a.file_name}`}>
                    <Trash2 />
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Rimuovere l'allegato?"
        description={<>Il file “{toDelete?.file_name}” verrà eliminato definitivamente dallo storage.</>}
        confirmLabel="Rimuovi"
        destructive
        onConfirm={() => {
          const a = toDelete
          setToDelete(null)
          if (a)
            void removeAttachment(a)
              .then(() => {
                toast.success('Allegato rimosso')
                return reload()
              })
              .catch((e) => {
                toast.error(friendlyError(e))
                return reload()
              })
        }}
      />
    </div>
  )
}

export function AttachmentCountIcon() {
  return <Paperclip className="size-3.5" aria-hidden="true" />
}

/* ---------------------------- Cronologia --------------------------- */

export function ActivityPanel({ entity, id }: { entity: 'clients' | 'quotes' | 'contracts' | 'monthly_items'; id: string }) {
  const { memberName } = useSession()
  const load = useCallback(() => listActivity(entity, id), [entity, id])
  const { data, error, loading, reload } = useLoader(load)
  if (loading && !data) return <LoadingState rows={2} />
  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!data || data.length === 0)
    return <EmptyState title="Nessuna modifica registrata" />
  return (
    <ol className="space-y-2" aria-label="Cronologia delle modifiche">
      {data.map((a: ActivityEntry) => (
        <li key={a.id} className="flex gap-3 text-sm">
          <History className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div>
            <span className="font-medium">{memberName(a.actor_id)}</span>{' '}
            {a.action === 'modificato'
              ? `ha modificato: ${a.changed_fields.map((f) => FIELD_LABELS[f] ?? f).join(', ')}`
              : a.action === 'convertito'
                ? 'ha convertito il preventivo in contratto'
                : `ha ${a.action} ${(ENTITY_LABELS[a.entity_type] ?? '').toLowerCase()}`}
            <div className="text-xs text-muted-foreground">{formatDateTime(a.created_at)}</div>
          </div>
        </li>
      ))}
    </ol>
  )
}
