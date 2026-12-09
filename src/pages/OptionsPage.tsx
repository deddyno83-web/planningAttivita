import { useEffect, useState } from 'react'
import { Navigate } from 'react-router'
import { toast } from 'sonner'
import { Download, FileLock2, ShieldCheck } from 'lucide-react'
import { useSession } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Explain, Field, PageHeader, PrivateBadge } from '@/components/common'
import { getAdminSetting } from '@/lib/api'
import { BackupPasswordError, decryptBackup } from '@/lib/backup'
import {
  autoBackupEnabled,
  downloadBackup,
  LAST_BACKUP_SETTING,
  LAST_NIGHTLY_SETTING,
  markAutoBackupDone,
  saveBytes,
  setAutoBackupEnabled,
} from '@/lib/backupApp'
import { friendlyError } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'

/** Data e ora leggibili; un valore non valido non deve mai rompere la pagina. */
const when = (v: string | null) => (v && !Number.isNaN(Date.parse(v)) ? formatDateTime(v) : null)

function BackupCard() {
  const [busy, setBusy] = useState<string | null>(null)
  const [auto, setAuto] = useState(autoBackupEnabled())
  const [last, setLast] = useState<string | null>(null)
  const [nightly, setNightly] = useState<string | null>(null)

  useEffect(() => {
    void getAdminSetting(LAST_BACKUP_SETTING).then(setLast).catch(() => undefined)
    void getAdminSetting(LAST_NIGHTLY_SETTING).then(setNightly).catch(() => undefined)
  }, [])

  const run = async () => {
    setBusy('Preparazione…')
    try {
      const r = await downloadBackup(setBusy)
      markAutoBackupDone()
      setLast(new Date().toISOString())
      toast.success(`Backup scaricato: dati e ${r.files} allegati${r.failed ? ` (${r.failed} non scaricati)` : ''}`)
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Backup dei dati <PrivateBadge />
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        <p className="text-muted-foreground">
          Il backup è un file .zip con tutti i dati (anche gli importi riservati), gli allegati e lo script per ripristinarli. Contiene dati
          personali: conservalo in un posto sicuro.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => void run()} disabled={busy !== null}>
            <Download /> {busy ?? 'Scarica backup ora'}
          </Button>
          <span className="text-muted-foreground">Ultimo backup dall'app: {when(last) ?? 'mai'}</span>
        </div>
        <label className="flex items-start gap-3 rounded-lg border p-3">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-[var(--color-primary)]"
            checked={auto}
            onChange={(e) => {
              setAutoBackupEnabled(e.target.checked)
              setAuto(e.target.checked)
            }}
          />
          <span>
            <span className="font-medium">Backup automatico su questo dispositivo</span>
            <span className="block text-muted-foreground">
              Alla prima apertura del giorno scarica da solo il backup nella cartella Download. Attivo di default sui computer, spento sui
              telefoni.
            </span>
          </span>
        </label>
        <div className="flex items-start gap-3 rounded-lg border p-3">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            <span className="font-medium">Copia notturna cifrata su GitHub</span>
            <span className="block text-muted-foreground">
              {when(nightly) ? `Ultima copia: ${when(nightly)}.` : 'Non ancora attiva.'} Ogni notte, anche a computer spento, salva un backup
              cifrato con la tua password (conservato 30 giorni). Per aprirlo usa il riquadro qui sotto.
            </span>
          </span>
        </div>
        <Explain label="Come si ripristina">
          Nel file .zip trovi LEGGIMI.txt con i passaggi: si crea un progetto Supabase nuovo, si eseguono le migrazioni, si incolla
          ripristino.sql nell'SQL Editor e si ricaricano gli allegati con lo script del progetto. I dati tornano identici, con codici, autori e
          versioni.
        </Explain>
      </CardContent>
    </Card>
  )
}

function DecryptCard() {
  const [file, setFile] = useState<File | null>(null)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  const open = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!file || !password) return
    setBusy(true)
    try {
      const zip = await decryptBackup(new Uint8Array(await file.arrayBuffer()), password)
      saveBytes(zip, file.name.replace(/\.(enc|bin)$/i, '') + (file.name.endsWith('.zip') ? '' : '.zip'))
      toast.success('Backup decifrato e scaricato')
      setPassword('')
    } catch (err) {
      toast.error(err instanceof BackupPasswordError ? err.message : friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileLock2 className="size-4" aria-hidden="true" /> Apri un backup cifrato
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void open(e)} className="grid gap-3 text-sm sm:max-w-md">
          <p className="text-muted-foreground">
            Scegli il file della copia notturna (scaricato da GitHub › Actions) e inserisci la password del backup. Il file viene decifrato solo
            qui nel browser e non viene inviato a nessuno.
          </p>
          <Field label="File del backup cifrato" htmlFor="enc-file">
            <Input id="enc-file" type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <Field label="Password del backup" htmlFor="enc-pass">
            <Input id="enc-pass" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <div>
            <Button type="submit" variant="outline" disabled={!file || !password || busy}>
              {busy ? 'Decifro…' : 'Decifra e scarica .zip'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

export function OptionsPage() {
  const { isAdmin } = useSession()
  if (!isAdmin) return <Navigate to="/" replace />
  return (
    <>
      <PageHeader title="Opzioni e backup" description="Impostazioni riservate all'amministratore." />
      <BackupCard />
      <DecryptCard />
    </>
  )
}
