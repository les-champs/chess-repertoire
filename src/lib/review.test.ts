import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { normalizeFen, playMove, START_FEN } from './chess'
import { addMove, createRepertoire, db, deleteMove, exportAll, importAll, saveCard } from './db'
import { countEligibleAhead, myPositions, pickReviewReply, reviewStatus } from './review'
import { formatDue, isDue, schedule } from './srs'
import { indexEdges, type MoveEdge } from './tree'

const HOUR = 3600_000
const DAY = 24 * HOUR

function build(lines: string[][]): MoveEdge[] {
  const edges: MoveEdge[] = []
  let id = 1
  for (const line of lines) {
    let fen = START_FEN
    for (const san of line) {
      const played = playMove(fen, san)!
      const fromFen = normalizeFen(fen)
      if (!edges.some((e) => e.fromFen === fromFen && e.san === played.san)) {
        edges.push({ id: id++, repertoireId: 1, fromFen, toFen: normalizeFen(played.fen), san: played.san })
      }
      fen = played.fen
    }
  }
  return edges
}

function fenAfter(sans: string[]): string {
  let fen = START_FEN
  for (const san of sans) fen = playMove(fen, san)!.fen
  return fen
}

describe('scheduling', () => {
  const now = new Date('2026-01-01T12:00:00Z')

  it('a newly learned move comes back within the hour', () => {
    const card = schedule(undefined, 'learned', now)
    expect(card.due.getTime() - now.getTime()).toBeLessThanOrEqual(HOUR)
    expect(card.reps).toBe(1)
  })

  it('a miss brings a card back sooner than a correct answer', () => {
    let card = schedule(undefined, 'learned', now)
    const later = new Date(card.due.getTime())
    card = schedule(card, 'correct', later) // graduates to days
    const reviewAt = new Date(card.due.getTime())
    const right = schedule(card, 'correct', reviewAt)
    const wrong = schedule(card, 'wrong', reviewAt)
    expect(right.due.getTime()).toBeGreaterThan(wrong.due.getTime())
    expect(right.due.getTime() - reviewAt.getTime()).toBeGreaterThan(DAY)
    expect(wrong.due.getTime() - reviewAt.getTime()).toBeLessThan(HOUR)
    expect(wrong.lapses).toBe(1)
    const hard = schedule(card, 'hard', reviewAt)
    expect(hard.due.getTime()).toBeLessThan(right.due.getTime())
    expect(hard.due.getTime()).toBeGreaterThan(wrong.due.getTime())
    expect(hard.lapses).toBe(0)
  })

  it('isDue and formatDue', () => {
    expect(isDue({ due: new Date(now.getTime() - 1) }, now)).toBe(true)
    expect(isDue({ due: new Date(now.getTime() + 1000) }, now)).toBe(false)
    expect(formatDue(new Date(now.getTime() + 10 * 60000), now)).toBe('in 10 min')
    expect(formatDue(new Date(now.getTime() + 3 * DAY), now)).toBe('in 3 days')
    expect(formatDue(new Date(now.getTime() + 20_000), now)).toBe('in under a minute')
  })
})

describe('review line picking', () => {
  // Black repertoire: 1.e4 c6 2.d4 d5 (3.e5 Bf5 | 3.Nc3 dxe4) and 2.Nc3 d5
  const edges = build([
    ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5'],
    ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4'],
    ['e4', 'c6', 'Nc3', 'd5'],
  ])
  const idx = indexEdges(edges)
  const mine = myPositions(edges, 'black')
  const afterE5 = normalizeFen(fenAfter(['e4', 'c6', 'd4', 'd5', 'e5']))

  it('finds one card per position where it is your move', () => {
    // after 1.e4, 2.d4, 2.Nc3, 3.e5, 3.Nc3
    expect(mine.size).toBe(5)
  })

  it('steers the opponent towards due positions', () => {
    const eligible = (fen: string) => fen === afterE5
    // After 1.e4 c6 only 2.d4 leads to the due position, whatever the random number.
    const fen = fenAfter(['e4', 'c6'])
    expect(pickReviewReply(idx, fen, eligible, () => 0.99)!.san).toBe('d4')
    expect(pickReviewReply(idx, fen, eligible, () => 0)!.san).toBe('d4')
    expect(pickReviewReply(idx, fenAfter(['e4', 'c6', 'd4', 'd5']), eligible, () => 0.99)!.san).toBe('e5')
  })

  it('ends the line when nothing due is ahead', () => {
    const eligible = (fen: string) => fen === afterE5
    const sideLine = fenAfter(['e4', 'c6', 'Nc3'])
    expect(countEligibleAhead(idx, sideLine, eligible)).toBe(0)
    expect(pickReviewReply(idx, fenAfter(['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5']), eligible)).toBeNull()
    expect(countEligibleAhead(idx, START_FEN, eligible)).toBe(1)
  })

  it('summarizes due, new and next due', () => {
    const now = new Date('2026-01-01T12:00:00Z')
    const cards = new Map([
      [afterE5, { due: new Date(now.getTime() - 1000) }],
      [normalizeFen(fenAfter(['e4'])), { due: new Date(now.getTime() + DAY) }],
    ])
    const status = reviewStatus(edges, cards, 'black', now)
    expect(status).toEqual({ due: 1, new: 3, learned: 2, nextDue: new Date(now.getTime() + DAY) })
  })
})

describe('cards in the database', () => {
  beforeEach(async () => {
    await Promise.all([db.cards.clear(), db.moves.clear(), db.repertoires.clear()])
  })

  async function addLine(rep: number, sans: string[]) {
    let fen = START_FEN
    for (const san of sans) {
      await addMove(rep, fen, san)
      fen = playMove(fen, san)!.fen
    }
  }

  it('deleting moves removes the cards of positions that lose their move', async () => {
    const rep = await createRepertoire('CK', 'black')
    await addLine(rep, ['e4', 'c6', 'd4', 'd5'])
    await addLine(rep, ['e4', 'c6', 'Nc3', 'd5'])
    const now = new Date()
    for (const sans of [['e4'], ['e4', 'c6', 'd4'], ['e4', 'c6', 'Nc3']]) {
      await saveCard({ ...schedule(undefined, 'learned', now), repertoireId: rep, fen: normalizeFen(fenAfter(sans)) })
    }
    const d4 = await db.moves.filter((m) => m.san === 'd4').first()
    await deleteMove(rep, d4!.id!)
    const left = (await db.cards.toArray()).map((c) => c.fen)
    expect(left.sort()).toEqual([normalizeFen(fenAfter(['e4'])), normalizeFen(fenAfter(['e4', 'c6', 'Nc3']))].sort())
  })

  it('backups keep review history, with real dates', async () => {
    const rep = await createRepertoire('CK', 'black')
    await addLine(rep, ['e4', 'c6'])
    const fen = normalizeFen(fenAfter(['e4']))
    await saveCard({ ...schedule(undefined, 'learned'), repertoireId: rep, fen })
    const json = JSON.parse(JSON.stringify(await exportAll()))
    await importAll(json)
    const [card] = await db.cards.toArray()
    expect(card.fen).toBe(fen)
    expect(card.due).toBeInstanceOf(Date)
  })

  it('still imports version 1 backups', async () => {
    await importAll({ app: 'chess-repertoire', version: 1, repertoires: [{ id: 5, name: 'Old', color: 'white', createdAt: 0 }], moves: [] })
    expect(await db.repertoires.count()).toBe(1)
    expect(await db.cards.count()).toBe(0)
  })
})
