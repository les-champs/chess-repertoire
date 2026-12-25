import { normalizeFen, playMove, START_FEN, type PlayedMove } from './chess'
import type { Folder, Shortcut } from './db'
import { movesFrom, type EdgeIndex, type MoveEdge } from './tree'

/**
 * The sheet: an opening written out as lines. Each line runs down the main line
 * until it ends; every side line, and every named move, starts a line of its own.
 */
export interface Cell {
  /** The moves from the start up to and including this one. */
  path: string[]
  edge: MoveEdge
}
export interface Line {
  cells: Cell[]
  name: string
  /** It runs into a position that is already written out in another line. */
  joins: boolean
}

export const startsWith = (path: string[], prefix: string[]) => prefix.length <= path.length && prefix.every((m, i) => m === path[i])
export const samePath = (a: string[], b: string[]) => a.length === b.length && startsWith(a, b)

/** "3.e5" or "3…Bf5": a move with its number. */
export function moveName(ply: number, san: string) {
  return `${moveNumber(ply)}${san}`
}
export function moveNumber(ply: number) {
  return `${Math.floor(ply / 2) + 1}${ply % 2 ? '…' : '.'}`
}

/** Moves written out from a point in the game: "6…Bc5 7.c3". A long run is cut short. */
export function runName(ply: number, sans: string[], max = 4): string {
  const shown = sans.length > max ? sans.slice(0, max - 1) : sans
  const text = shown.map((san, i) => (i === 0 || (ply + i) % 2 === 0 ? moveName(ply + i, san) : san)).join(' ')
  return shown.length < sans.length ? `${text} and ${sans.length - shown.length} more` : text
}

/** Play a list of SAN moves from the start; stops at the first illegal one. */
export function playPath(path: string[]): PlayedMove[] {
  const out: PlayedMove[] = []
  let fen = START_FEN
  for (const san of path) {
    const p = playMove(fen, san)
    if (!p) break
    out.push(p)
    fen = p.fen
  }
  return out
}

export const fenBefore = (played: PlayedMove[], ply: number) => played[ply - 1]?.fen ?? START_FEN

/** The stored moves along a path; it stops at the first one that isn't in the repertoire. */
export function savedAlong(idx: EdgeIndex, played: PlayedMove[]): MoveEdge[] {
  const out: MoveEdge[] = []
  for (let i = 0; i < played.length; i++) {
    const edge = movesFrom(idx, fenBefore(played, i)).find((e) => e.san === played[i].san)
    if (!edge) break
    out.push(edge)
  }
  return out
}

/** Moves being tried have ids below zero: they aren't in the database. */
export const isTried = (edge: MoveEdge) => (edge.id ?? 0) < 0

/** The index as it would be with the moves being tried in it, and the last of those. */
export function withTried(idx: EdgeIndex, played: PlayedMove[], from: number, repertoireId: number): { idx: EdgeIndex; last?: MoveEdge } {
  const out = new Map(idx)
  let last: MoveEdge | undefined
  for (let i = from; i < played.length; i++) {
    const fromFen = normalizeFen(fenBefore(played, i))
    const here = out.get(fromFen) ?? []
    last = here.find((e) => e.san === played[i].san)
    if (last) continue
    last = { id: -1 - i, repertoireId, fromFen, toFen: normalizeFen(played[i].fen), san: played[i].san }
    out.set(fromFen, [...here, last])
  }
  return { idx: out, last }
}

/**
 * Every line after a position. `nameOf` gives a move's name, or null when it has
 * none; a named move starts a new line even in the middle of the main line.
 */
export function linesFrom(idx: EdgeIndex, home: string[], nameOf: (cell: Cell) => string | null): Line[] {
  const out: Line[] = []
  const way = playPath(home)
  const homeFen = normalizeFen(way.at(-1)?.fen ?? START_FEN)
  // Each position is written out once, so transpositions and repetitions end instead of going round.
  const seen = new Set([normalizeFen(START_FEN), ...way.map((p) => normalizeFen(p.fen))])
  const after = (path: string[], fen: string): Cell[] => (idx.get(fen) ?? []).map((edge) => ({ path: [...path, edge.san], edge }))
  // A list of lines still to write, last one next (not recursion: imported studies can be very deep).
  const todo = after(home, homeFen).reverse()
  while (todo.length) {
    const first = todo.pop()!
    const line: Line = { cells: [first], name: nameOf(first) ?? '', joins: false }
    const later: Cell[] = []
    let next: Cell | null = null
    for (;;) {
      const { path, edge } = line.cells.at(-1)!
      if (seen.has(edge.toFen)) {
        line.joins = idx.has(edge.toFen)
        break
      }
      seen.add(edge.toFen)
      const [main, ...sides] = after(path, edge.toFen)
      if (!main) break
      later.push(...sides)
      if (nameOf(main) != null) {
        next = main
        break
      }
      line.cells.push(main)
    }
    out.push(line)
    todo.push(...later.reverse())
    if (next) todo.push(next)
  }
  return out
}

/** Names by path: saved positions, and the openings that start there. */
export function namesByPath(folders: Folder[], except?: number): Map<string, string> {
  const out = new Map<string, string>()
  for (const f of folders) if (f.path?.length && f.id !== except) out.set(f.path.join(' '), f.name)
  for (const f of folders) for (const s of f.shortcuts) out.set(s.path.join(' '), s.name)
  return out
}

/**
 * Where an opening starts. Ones made before openings had a start begin where the
 * positions saved in them part ways. Null: nothing in it yet.
 */
export function homeOf(folder: Folder, folders: Folder[], depth = 0): string[] | null {
  if (folder.path?.length) return folder.path
  const inside = [
    ...folder.shortcuts.map((s) => s.path),
    ...(depth < 20 ? folders.filter((f) => f.parentId === folder.id).flatMap((f) => [homeOf(f, folders, depth + 1) ?? []]) : []),
  ].filter((p) => p.length)
  if (!inside.length) return null
  let n = 0
  while (inside.every((p) => p.length > n && p[n] === inside[0][n])) n++
  return inside[0].slice(0, n)
}

/** Saved positions that no line in the sheet starts at: where the opening itself starts, or moves you've since deleted. */
export function looseShortcuts(shortcuts: Shortcut[], lines: Line[]): Shortcut[] {
  return shortcuts.filter((s) => !lines.some((l) => l.name === s.name && !isTried(l.cells[0].edge) && samePath(l.cells[0].path, s.path)))
}
