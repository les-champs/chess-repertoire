import Dexie, { type Table } from 'dexie'
import { normalizeFen, playMove, type Color } from './chess'
import { findUnreachable, indexEdges, type MoveEdge } from './tree'
import type { CardRecord } from './srs'
import type { ArrowColor, MoveMark } from './arrows'

export interface Repertoire {
  id?: number
  name: string
  color: Color
  createdAt: number
}

/** A saved position: the moves from the start that lead to it. */
export interface Shortcut {
  id: string
  name: string
  path: string[]
}

/**
 * A named group of shortcuts inside a repertoire (e.g. "French" with its tabiyas).
 * Folders can sit inside other folders, and each has a home position: the moves
 * on the board when it was made, which opening the folder jumps to.
 */
export interface Folder {
  id?: number
  repertoireId: number
  name: string
  order: number
  shortcuts: Shortcut[]
  /** The folder this one sits in; none for a top-level folder. */
  parentId?: number
  /** Its home position. Folders from before this existed have none. */
  path?: string[]
}

/** The folders directly inside `parentId` (top level when undefined), in order. */
export function childFolders(folders: Folder[], parentId: number | undefined): Folder[] {
  return folders.filter((f) => f.parentId === parentId).sort((a, b) => a.order - b.order)
}

/** A folder and every folder inside it, at any depth. */
export function folderSubtree(folders: Folder[], id: number): Folder[] {
  const out: Folder[] = []
  const walk = (fid: number) => {
    const f = folders.find((x) => x.id === fid)
    if (!f || out.includes(f)) return
    out.push(f)
    for (const c of folders) if (c.parentId === fid) walk(c.id!)
  }
  walk(id)
  return out
}

/**
 * The folder the position belongs to: the deepest one whose home position the
 * moves pass through. New folders and saved positions there go into it only.
 */
export function folderAt(folders: Folder[], path: string[]): Folder | null {
  let best: Folder | null = null
  let bestDepth = -1
  for (const f of folders) {
    const home = f.path
    // One without a start yet has no positions of its own.
    if (!home?.length || home.length > path.length || !home.every((m, i) => m === path[i])) continue
    const depth = folderAncestors(folders, f.id!).length
    if (home.length > (best?.path!.length ?? -1) || (home.length === best!.path!.length && depth > bestDepth)) {
      best = f
      bestDepth = depth
    }
  }
  return best
}

/** The folder's parents, outermost first ("French" for a "Winawer" folder inside it). */
export function folderAncestors(folders: Folder[], id: number): Folder[] {
  const out: Folder[] = []
  let f = folders.find((x) => x.id === id)
  while (f?.parentId != null && out.length < 50) {
    f = folders.find((x) => x.id === f!.parentId)
    if (f) out.unshift(f)
  }
  return out
}

class RepertoireDB extends Dexie {
  repertoires!: Table<Repertoire, number>
  moves!: Table<MoveEdge, number>
  cards!: Table<CardRecord, [number, string]>
  folders!: Table<Folder, number>

  constructor() {
    super('chess-repertoire')
    this.version(1).stores({
      repertoires: '++id, name',
      moves: '++id, repertoireId, [repertoireId+fromFen], &[repertoireId+fromFen+san]',
    })
    // v2: spaced-repetition cards, one per position where it's your move.
    this.version(2).stores({
      repertoires: '++id, name',
      moves: '++id, repertoireId, [repertoireId+fromFen], &[repertoireId+fromFen+san]',
      cards: '[repertoireId+fen], repertoireId',
    })
    // v3: folders of shortcuts to positions.
    this.version(3).stores({
      repertoires: '++id, name',
      moves: '++id, repertoireId, [repertoireId+fromFen], &[repertoireId+fromFen+san]',
      cards: '[repertoireId+fen], repertoireId',
      folders: '++id, repertoireId',
    })
  }
}

export const db = new RepertoireDB()

export function createRepertoire(name: string, color: Color): Promise<number> {
  return db.repertoires.add({ name: name.trim(), color, createdAt: Date.now() })
}

export function renameRepertoire(id: number, name: string) {
  return db.repertoires.update(id, { name: name.trim() })
}

/** Everything a repertoire owns, so a delete can be undone. */
export interface RepertoireSnapshot {
  repertoire: Repertoire
  moves: MoveEdge[]
  cards: CardRecord[]
  folders: Folder[]
}

/** Delete a repertoire and everything in it. Returns what was removed, for undo. */
export function deleteRepertoire(id: number): Promise<RepertoireSnapshot | null> {
  return db.transaction('rw', [db.repertoires, db.moves, db.cards, db.folders], async () => {
    const repertoire = await db.repertoires.get(id)
    if (!repertoire) return null
    const snapshot: RepertoireSnapshot = {
      repertoire,
      moves: await db.moves.where('repertoireId').equals(id).toArray(),
      cards: await db.cards.where('repertoireId').equals(id).toArray(),
      folders: await db.folders.where('repertoireId').equals(id).toArray(),
    }
    await db.moves.where('repertoireId').equals(id).delete()
    await db.folders.where('repertoireId').equals(id).delete()
    await db.cards.where('repertoireId').equals(id).delete()
    await db.repertoires.delete(id)
    return snapshot
  })
}

/** Put back a deleted repertoire exactly as it was (same ids). */
export function restoreRepertoire(snapshot: RepertoireSnapshot) {
  return db.transaction('rw', [db.repertoires, db.moves, db.cards, db.folders], async () => {
    await db.repertoires.put(snapshot.repertoire)
    await db.moves.bulkPut(snapshot.moves)
    await db.cards.bulkPut(snapshot.cards)
    await db.folders.bulkPut(snapshot.folders)
  })
}

/** Add a move to a repertoire (or return it if it's already there). `fen` is the full FEN before the move. */
export async function addMove(repertoireId: number, fen: string, san: string): Promise<MoveEdge> {
  const played = playMove(fen, san)
  if (!played) throw new Error(`Illegal move ${san}`)
  const fromFen = normalizeFen(fen)
  const existing = await db.moves
    .where('[repertoireId+fromFen+san]')
    .equals([repertoireId, fromFen, played.san])
    .first()
  if (existing) return existing
  const edge: MoveEdge = { repertoireId, fromFen, toFen: normalizeFen(played.fen), san: played.san }
  edge.id = await db.moves.add(edge)
  return edge
}

/** Moves and review cards taken out by a delete, kept so it can be undone. */
export interface RemovedMoves {
  edges: MoveEdge[]
  cards: CardRecord[]
}

/**
 * Delete a move and anything after it that is no longer reachable, plus the
 * review cards of positions that no longer have a move. Returns what was removed.
 */
export function deleteMove(repertoireId: number, moveId: number): Promise<RemovedMoves> {
  return db.transaction('rw', db.moves, db.cards, async () => {
    const target = await db.moves.get(moveId)
    if (!target) return { edges: [], cards: [] }
    await db.moves.delete(moveId)
    const remaining = await db.moves.where('repertoireId').equals(repertoireId).toArray()
    const orphans = findUnreachable(remaining)
    await db.moves.bulkDelete(orphans.map((e) => e.id!))
    const orphanSet = new Set(orphans)
    const positions = new Set(remaining.filter((e) => !orphanSet.has(e)).map((e) => e.fromFen))
    const cards = await db.cards
      .where('repertoireId')
      .equals(repertoireId)
      .filter((c) => !positions.has(c.fen))
      .toArray()
    await db.cards.bulkDelete(cards.map((c) => [c.repertoireId, c.fen] as [number, string]))
    return { edges: [target, ...orphans], cards }
  })
}

/** Undo a deleteMove. */
export function restoreMoves(removed: RemovedMoves) {
  return db.transaction('rw', db.moves, db.cards, async () => {
    await db.moves.bulkPut(removed.edges)
    await db.cards.bulkPut(removed.cards)
  })
}

/** What keeping some moves changed, so it can be undone. */
export interface KeptMoves {
  added: number[]
  removed: RemovedMoves
  /** The moves that were at the first position, as they were. */
  siblings: MoveEdge[]
}

/**
 * Put a run of moves in the repertoire, from a position (full FEN). With `replace`,
 * the first one takes the place of the main move there, which goes with what follows it.
 */
export function keepMoves(repertoireId: number, fen: string, sans: string[], replace = false): Promise<KeptMoves> {
  return db.transaction('rw', db.moves, db.cards, async () => {
    const at = normalizeFen(fen)
    const siblings = await db.moves.where('[repertoireId+fromFen]').equals([repertoireId, at]).toArray()
    const known = new Set((await db.moves.where('repertoireId').equals(repertoireId).primaryKeys()) as number[])
    const added: number[] = []
    let first: MoveEdge | undefined
    let next = fen
    for (const san of sans) {
      const played = playMove(next, san)
      if (!played) throw new Error(`Illegal move ${san}`)
      const edge = await addMove(repertoireId, next, san)
      first ??= edge
      if (!known.has(edge.id!)) added.push(edge.id!)
      next = played.fen
    }
    let removed: RemovedMoves = { edges: [], cards: [] }
    const old = replace ? indexEdges(siblings).get(at)?.[0] : undefined
    if (old && first && old.id !== first.id) {
      await makeMainline(first.id!)
      removed = await deleteMove(repertoireId, old.id!)
    }
    return { added, removed, siblings }
  })
}

/** Undo a keepMoves. */
export function undoKept(kept: KeptMoves) {
  return db.transaction('rw', db.moves, db.cards, async () => {
    await db.moves.bulkDelete(kept.added)
    await db.moves.bulkPut([...kept.removed.edges, ...kept.siblings])
    await db.cards.bulkPut(kept.removed.cards)
  })
}

/** Change moves with something that can be undone: gives back how they were. */
export async function changeMoves(ids: number[], change: () => Promise<unknown>): Promise<() => Promise<unknown>> {
  const before = (await db.moves.bulkGet(ids)).filter((e): e is MoveEdge => !!e)
  await change()
  return () => db.moves.bulkPut(before)
}

/**
 * Name the line that starts with a move (empty: no name). The name is kept on the
 * move; a position saved there under the old name goes, so there is one name only.
 */
export function nameLine(repertoireId: number, moveId: number, path: string[], name: string) {
  const at = path.join(' ')
  return db.transaction('rw', db.moves, db.folders, async () => {
    await db.moves.update(moveId, { name: name.trim() || undefined })
    for (const f of await db.folders.where('repertoireId').equals(repertoireId).toArray()) {
      const shortcuts = f.shortcuts.filter((s) => s.path.join(' ') !== at)
      if (shortcuts.length < f.shortcuts.length) await db.folders.update(f.id!, { shortcuts })
    }
  })
}

export interface MergeResult {
  added: number
  alreadyThere: number
  notesAdded: number
  marksAdded: number
}

/**
 * Merge moves (e.g. from a PGN) into a repertoire. Existing moves are kept;
 * a note or mark is only filled in where the move doesn't have one yet.
 */
export function mergeMoves(repertoireId: number, edges: MoveEdge[]): Promise<MergeResult> {
  return db.transaction('rw', db.moves, async () => {
    const result: MergeResult = { added: 0, alreadyThere: 0, notesAdded: 0, marksAdded: 0 }
    const current = await db.moves.where('repertoireId').equals(repertoireId).toArray()
    const existing = new Map(current.map((e) => [`${e.fromFen}|${e.san}`, e]))
    const toAdd: MoveEdge[] = []
    for (const edge of edges) {
      const found = existing.get(`${edge.fromFen}|${edge.san}`)
      if (!found) {
        const { id: _id, ...rest } = edge
        toAdd.push({ ...rest, repertoireId })
        continue
      }
      result.alreadyThere++
      if (edge.comment && !found.comment) {
        await db.moves.update(found.id!, { comment: edge.comment })
        result.notesAdded++
      }
      if (edge.mark && !found.mark) {
        await db.moves.update(found.id!, { mark: edge.mark })
        result.marksAdded++
      }
    }
    await db.moves.bulkAdd(toAdd)
    result.added = toAdd.length
    return result
  })
}

export function saveCard(card: CardRecord) {
  return db.cards.put(card)
}

export function setMark(moveId: number, mark: MoveMark | undefined) {
  return db.moves.update(moveId, { mark })
}

export function setArrowColor(moveId: number, arrowColor: ArrowColor | undefined) {
  return db.moves.update(moveId, { arrowColor })
}

/** Make a move the main line at its position (and no longer any of its siblings). */
export function makeMainline(moveId: number) {
  return db.transaction('rw', db.moves, async () => {
    const edge = await db.moves.get(moveId)
    if (!edge) return
    const siblings = await db.moves.where('[repertoireId+fromFen]').equals([edge.repertoireId, edge.fromFen]).toArray()
    await db.moves.bulkUpdate(siblings.map((e) => ({ key: e.id!, changes: { main: e.id === moveId ? true : undefined } })))
  })
}

export function setComment(moveId: number, comment: string) {
  return db.moves.update(moveId, { comment: comment.trim() || undefined })
}

// ---- Folders and shortcuts ----------------------------------------------------

/** Make a folder whose home is `path` (the board when it was made), optionally inside another folder. */
export async function createFolder(repertoireId: number, name: string, path: string[] = [], parentId?: number): Promise<number> {
  const last = await db.folders.where('repertoireId').equals(repertoireId).toArray()
  const order = Math.max(0, ...last.map((f) => f.order + 1))
  const folder: Folder = { repertoireId, name: name.trim(), order, shortcuts: [], path: [...path] }
  if (parentId != null) folder.parentId = parentId
  return db.folders.add(folder)
}

export function setFolderPath(id: number, path: string[]) {
  return db.folders.update(id, { path: [...path] })
}

export function renameFolder(id: number, name: string) {
  return db.folders.update(id, { name: name.trim() })
}

/** Delete a folder and the folders inside it. Returns them, for undo. */
export function deleteFolder(id: number): Promise<Folder[]> {
  return db.transaction('rw', db.folders, async () => {
    const f = await db.folders.get(id)
    if (!f) return []
    const removed = folderSubtree(await db.folders.where('repertoireId').equals(f.repertoireId).toArray(), id)
    await db.folders.bulkDelete(removed.map((x) => x.id!))
    return removed
  })
}

function newId() {
  return Math.random().toString(36).slice(2, 10)
}

async function changeShortcuts(folderId: number, change: (list: Shortcut[]) => Shortcut[]) {
  await db.transaction('rw', db.folders, async () => {
    const folder = await db.folders.get(folderId)
    if (folder) await db.folders.update(folderId, { shortcuts: change(folder.shortcuts) })
  })
}

export function addShortcut(folderId: number, name: string, path: string[]) {
  return changeShortcuts(folderId, (list) => [...list, { id: newId(), name: name.trim(), path: [...path] }])
}

export function renameShortcut(folderId: number, shortcutId: string, name: string) {
  return changeShortcuts(folderId, (list) => list.map((s) => (s.id === shortcutId ? { ...s, name: name.trim() } : s)))
}

export function deleteShortcut(folderId: number, shortcutId: string) {
  return changeShortcuts(folderId, (list) => list.filter((s) => s.id !== shortcutId))
}

// ---- Backup -----------------------------------------------------------------

export interface Backup {
  app: 'chess-repertoire'
  version: 3
  exportedAt: string
  repertoires: Repertoire[]
  moves: MoveEdge[]
  cards: CardRecord[]
  folders: Folder[]
}

export async function exportAll(): Promise<Backup> {
  return {
    app: 'chess-repertoire',
    version: 3,
    exportedAt: new Date().toISOString(),
    repertoires: await db.repertoires.toArray(),
    moves: await db.moves.toArray(),
    cards: await db.cards.toArray(),
    folders: await db.folders.toArray(),
  }
}

/** What a backup file holds, to show before replacing anything. Throws if it isn't a backup. */
export function describeBackup(data: unknown): { repertoires: number; moves: number; exportedAt?: string } {
  const backup = data as Partial<Backup>
  if (backup?.app !== 'chess-repertoire' || !Array.isArray(backup.repertoires) || !Array.isArray(backup.moves)) {
    throw new Error("This file isn't a repertoire backup.")
  }
  return { repertoires: backup.repertoires.length, moves: backup.moves.length, exportedAt: backup.exportedAt }
}

/** Replace everything with the contents of a backup file (older backups may have no review history or folders). */
export async function importAll(data: unknown) {
  const backup = data as Partial<Backup>
  if (backup?.app !== 'chess-repertoire' || !Array.isArray(backup.repertoires) || !Array.isArray(backup.moves)) {
    throw new Error("This file isn't a repertoire backup.")
  }
  // JSON turns dates into strings: turn them back.
  const cards = (backup.cards ?? []).map((c) => ({
    ...c,
    due: new Date(c.due),
    ...(c.last_review ? { last_review: new Date(c.last_review) } : {}),
  }))
  await db.transaction('rw', [db.repertoires, db.moves, db.cards, db.folders], async () => {
    await db.folders.clear()
    await db.cards.clear()
    await db.moves.clear()
    await db.repertoires.clear()
    await db.repertoires.bulkAdd(backup.repertoires!)
    await db.moves.bulkAdd(backup.moves!)
    await db.cards.bulkAdd(cards)
    await db.folders.bulkAdd(backup.folders ?? [])
  })
}
