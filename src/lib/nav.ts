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

/** Open a position on a repertoire's Build page. */
export function goToPosition(repertoireId: number, path: string[]) {
  savePath(repertoireId, path)
  const target = href('build', repertoireId)
  if (location.hash !== target) location.hash = target
  else send({ type: 'goto', repertoireId, path })
}
