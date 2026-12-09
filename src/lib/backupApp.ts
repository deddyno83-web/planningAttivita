import { supabase } from './supabase'
import { setAdminSetting } from './api'
import { attachmentPaths, buildBackupZip, type BackupData } from './backup'
import { todayIso } from './dates'

const BUCKET = 'allegati'
const AUTO_KEY = 'gc_auto_backup'
const LAST_AUTO_KEY = 'gc_last_auto_backup'
export const LAST_BACKUP_SETTING = 'last_backup_at'
export const LAST_NIGHTLY_SETTING = 'last_nightly_backup_at'

export function saveBytes(bytes: Uint8Array, name: string, type = 'application/zip'): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Crea lo zip del backup completo (dati, script di ripristino, allegati) e lo scarica. */
export async function downloadBackup(onProgress?: (text: string) => void): Promise<{ files: number; failed: number }> {
  onProgress?.('Lettura dei dati…')
  const { data, error } = await supabase.rpc('admin_backup')
  if (error) throw error
  const backup = data as BackupData
  const paths = attachmentPaths(backup)
  const files = new Map<string, Uint8Array>()
  const failed: string[] = []
  for (const [i, path] of paths.entries()) {
    onProgress?.(`Allegati ${i + 1} di ${paths.length}…`)
    const res = await supabase.storage.from(BUCKET).download(path)
    if (res.error || !res.data) failed.push(path)
    else files.set(path, new Uint8Array(await res.data.arrayBuffer()))
  }
  onProgress?.('Creazione del file…')
  const zip = buildBackupZip(backup, files, failed)
  const stamp = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Rome' }).slice(0, 16).replace(/[ :]/g, '-')
  saveBytes(zip, `backup-gestionale-${stamp}.zip`)
  try {
    await setAdminSetting(LAST_BACKUP_SETTING, new Date().toISOString())
  } catch {
    /* il backup è comunque scaricato */
  }
  return { files: files.size, failed: failed.length }
}

/** Il backup automatico vale per questo dispositivo: attivo di default sui computer, non sui telefoni. */
export function autoBackupEnabled(): boolean {
  try {
    const v = localStorage.getItem(AUTO_KEY)
    if (v !== null) return v === '1'
    return window.matchMedia('(pointer: fine)').matches
  } catch {
    return false
  }
}
export function setAutoBackupEnabled(on: boolean): void {
  localStorage.setItem(AUTO_KEY, on ? '1' : '0')
}
export function autoBackupDueToday(): boolean {
  try {
    return autoBackupEnabled() && localStorage.getItem(LAST_AUTO_KEY) !== todayIso()
  } catch {
    return false
  }
}
export function markAutoBackupDone(): void {
  localStorage.setItem(LAST_AUTO_KEY, todayIso())
}
