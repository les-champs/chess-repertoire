import { readLocal, writeLocal } from './local'
import { send } from './bus'

/** The pages: Build (edit lines) and Train (review and practice). */
export type Page = 'build' | 'train'

export type Route = { page: 'root' } | { page: Page; id: number }

export function parseRoute(hash: string): Route {
  const m = hash.match(/^#\/(build|train|review|drill)\/(\d+)$/)
  if (!m) return { page: 'root' }
  // Review and Practice became one Train page: old links still work.
  const page = m[1] === 'build' ? 'build' : 'train'
  return { page, id: Number(m[2]) }
}

export const href = (page: Page, id: number) => `#/${page}/${id}`

/** The page and repertoire you were last on, so the app reopens there. */
export function lastPlace(): { page: Page; id: number } | null {
  return readLocal('last-place', null)
}
export function rememberPlace(page: Page, id: number) {
  writeLocal('last-place', { page, id })
}

/** The position (moves from the start) last shown on a repertoire's Build page. */
export function savedPath(repertoireId: number): string[] {
  const p = readLocal<unknown>(`path-${repertoireId}`, [])
  return Array.isArray(p) && p.every((m) => typeof m === 'string') ? p : []
}
export function savePath(repertoireId: number, path: string[]) {
  writeLocal(`path-${repertoireId}`, path)
}

/** The opening last open in a repertoire: null for all of it, undefined when none was picked yet. */
export function savedOpening(repertoireId: number): number | null | undefined {
  const id = readLocal<unknown>(`open-${repertoireId}`, undefined)
  return typeof id === 'number' || id === null ? id : undefined
}
export function saveOpening(repertoireId: number, id: number | null | undefined) {
  writeLocal(`open-${repertoireId}`, id)
}

/** Open a position on a repertoire's Build page, in a given opening or whichever it belongs to. */
export function goToPosition(repertoireId: number, path: string[], opening?: number) {
  savePath(repertoireId, path)
  saveOpening(repertoireId, opening)
  // The page may be showing this repertoire already (while training, for one).
  send({ type: 'goto', repertoireId, path, opening })
  location.hash = href('build', repertoireId)
}
