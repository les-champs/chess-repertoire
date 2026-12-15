import Dexie, { type Table } from 'dexie'
import { normalizeFen, playMove, type Color } from './chess'
import { findUnreachable, type MoveEdge } from './tree'
import type { CardRecord } from './srs'
import type { ArrowColor, MoveMark } from './arrows'

export interface Repertoire {
  id?: number
  name: string
  color: Color
  createdAt: number
}

class RepertoireDB extends Dexie {
  repertoires!: Table<Repertoire, number>
  moves!: Table<MoveEdge, number>
  cards!: Table<CardRecord, [number, string]>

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
  }
}

export const db = new RepertoireDB()

export function createRepertoire(name: string, color: Color): Promise<number> {
  return db.repertoires.add({ name: name.trim(), color, createdAt: Date.now() })
}

export function renameRepertoire(id: number, name: string) {
  return db.repertoires.update(id, { name: name.trim() })
}

export function deleteRepertoire(id: number) {
  return db.transaction('rw', db.repertoires, db.moves, db.cards, async () => {
    await db.moves.where('repertoireId').equals(id).delete()
    await db.cards.where('repertoireId').equals(id).delete()
    await db.repertoires.delete(id)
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

/**
 * Delete a move and anything after it that is no longer reachable, plus the
 * review cards of positions that no longer have a move. Returns how many moves were removed.
 */
export function deleteMove(repertoireId: number, moveId: number): Promise<number> {
  return db.transaction('rw', db.moves, db.cards, async () => {
    await db.moves.delete(moveId)
    const remaining = await db.moves.where('repertoireId').equals(repertoireId).toArray()
    const orphans = new Set(findUnreachable(remaining))
    await db.moves.bulkDelete([...orphans].map((e) => e.id!))
    const positions = new Set(remaining.filter((e) => !orphans.has(e)).map((e) => e.fromFen))
    await db.cards
      .where('repertoireId')
      .equals(repertoireId)
      .filter((c) => !positions.has(c.fen))
      .delete()
    return orphans.size + 1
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

// ---- Backup -----------------------------------------------------------------

export interface Backup {
  app: 'chess-repertoire'
  version: 2
  exportedAt: string
  repertoires: Repertoire[]
  moves: MoveEdge[]
  cards: CardRecord[]
}

export async function exportAll(): Promise<Backup> {
  return {
    app: 'chess-repertoire',
    version: 2,
    exportedAt: new Date().toISOString(),
    repertoires: await db.repertoires.toArray(),
    moves: await db.moves.toArray(),
    cards: await db.cards.toArray(),
  }
}

/** Replace everything with the contents of a backup file (version 1 backups have no review history). */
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
  await db.transaction('rw', db.repertoires, db.moves, db.cards, async () => {
    await db.cards.clear()
    await db.moves.clear()
    await db.repertoires.clear()
    await db.repertoires.bulkAdd(backup.repertoires!)
    await db.moves.bulkAdd(backup.moves!)
    await db.cards.bulkAdd(cards)
  })
}
