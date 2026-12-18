import { exportAll } from './db'
import { readLocal, writeLocal } from './local'

const LAST_BACKUP = 'last-backup'
/** After this long without a backup, Settings shows a reminder. */
export const BACKUP_REMINDER_DAYS = 7

/** Download everything as a JSON file and remember when. */
export async function downloadBackup() {
  const data = await exportAll()
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  const d = new Date()
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  a.download = `chess-repertoire-${day}.json`
  a.click()
  URL.revokeObjectURL(a.href)
  writeLocal(LAST_BACKUP, Date.now())
}

export function lastBackup(): number | null {
  return readLocal<number | null>(LAST_BACKUP, null)
}

export function backupOverdue(hasData: boolean, now = Date.now()): boolean {
  if (!hasData) return false
  const last = lastBackup()
  return last == null || now - last > BACKUP_REMINDER_DAYS * 86_400_000
}

/** "today", "yesterday", "12 days ago", "never". */
export function formatAgo(time: number | null, now = Date.now()): string {
  if (time == null) return 'never'
  const days = Math.floor((now - time) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  return `${days} days ago`
}

/** Ask the browser not to clear this site's data when space runs low (Safari otherwise may after a week away). */
export async function requestPersist(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}

export async function isPersisted(): Promise<boolean> {
  try {
    return (await navigator.storage?.persisted?.()) ?? false
  } catch {
    return false
  }
}
