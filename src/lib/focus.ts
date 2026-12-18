import { START_FEN, playMove, type PlayedMove } from './chess'
import { folderSubtree, type Folder } from './db'
import { reachable } from './review'
import { movesFrom, type EdgeIndex } from './tree'

/**
 * What Train drills: the whole repertoire, one folder (all its shortcuts), a
 * single shortcut, or any position (path) picked on the Build page. Lines then
 * start from those positions.
 */
export type Focus = { folderId: number; shortcutId?: string } | { path: string[] } | null

/** A place lines can start from: the moves that lead there and the position they reach. */
export interface Start {
  path: string[]
  moves: PlayedMove[]
  fen: string
}

export function startFromPath(path: string[]): Start | null {
  const moves: PlayedMove[] = []
  let fen = START_FEN
  for (const san of path) {
    const p = playMove(fen, san)
    if (!p) return null
    moves.push(p)
    fen = p.fen
  }
  return { path, moves, fen }
}

/** The focus, if it still points at something that exists (folders and shortcuts can be deleted). */
export function resolveFocus(folders: Folder[], focus: Focus): Focus {
  if (!focus) return null
  if ('path' in focus) return Array.isArray(focus.path) && startFromPath(focus.path) ? focus : null
  const folder = folders.find((f) => f.id === focus.folderId)
  if (!folder) return null
  if (focus.shortcutId && !folder.shortcuts.some((s) => s.id === focus.shortcutId)) return { folderId: folder.id! }
  return focus
}

/**
 * Where lines start for a focus. A folder starts from its home position and from
 * every shortcut in it and in the folders inside it; an empty one with no home has none.
 */
export function focusStarts(folders: Folder[], focus: Focus): Start[] {
  const f = resolveFocus(folders, focus)
  if (!f) return [startFromPath([])!]
  if ('path' in f) return [startFromPath(f.path)!]
  const folder = folders.find((x) => x.id === f.folderId)!
  if (f.shortcutId) return folder.shortcuts.filter((s) => s.id === f.shortcutId).flatMap((s) => startFromPath(s.path) ?? [])
  const paths = folderSubtree(folders, folder.id!).flatMap((x) => [...(x.path ? [x.path] : []), ...x.shortcuts.map((s) => s.path)])
  const seen = new Set<string>()
  return paths.flatMap((p) => {
    const key = p.join(' ')
    if (seen.has(key)) return []
    seen.add(key)
    return startFromPath(p) ?? []
  })
}

/** Every position you can reach from any of the starts: the part of the repertoire in focus. */
export function focusPositions(idx: EdgeIndex, starts: Start[]): Set<string> {
  const out = new Set<string>()
  for (const s of starts) for (const f of reachable(idx, s.fen)) out.add(f)
  return out
}

/** Only starts the repertoire has moves after. */
export function playableStarts(idx: EdgeIndex, starts: Start[]): Start[] {
  return starts.filter((s) => movesFrom(idx, s.fen).length > 0)
}

/** Pick a start at random, weighted (e.g. by how many lines or how much due work follow it). */
export function pickStart(starts: Start[], weight: (s: Start) => number, rand: () => number = Math.random): Start | null {
  const weights = starts.map(weight)
  const total = weights.reduce((a, b) => a + b, 0)
  if (total <= 0) return null
  let r = rand() * total
  for (let i = 0; i < starts.length; i++) {
    r -= weights[i]
    if (r < 0 && weights[i] > 0) return starts[i]
  }
  return starts[weights.findLastIndex((w) => w > 0)]
}
