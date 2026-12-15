import { normalizeFen, sideToMove, type Color } from './chess'
import { movesFrom, type EdgeIndex, type MoveEdge } from './tree'
import type { Card } from './srs'

/**
 * Review sessions play whole lines from the start, so you meet each position
 * in context. The app steers the opponent's replies towards positions that
 * are due (or new), and ends a line once nothing due is left ahead in it.
 */

/** Positions where it's your turn and the repertoire has a move: one card each. */
export function myPositions(edges: MoveEdge[], color: Color): Set<string> {
  const out = new Set<string>()
  for (const e of edges) if (sideToMove(e.fromFen) === color) out.add(e.fromFen)
  return out
}

/** Every position reachable from `fen` (including itself). */
export function reachable(idx: EdgeIndex, fen: string): Set<string> {
  const start = normalizeFen(fen)
  const seen = new Set([start])
  const stack = [start]
  while (stack.length) {
    for (const e of idx.get(stack.pop()!) ?? []) {
      if (!seen.has(e.toFen)) {
        seen.add(e.toFen)
        stack.push(e.toFen)
      }
    }
  }
  return seen
}

export type Eligible = (fen: string) => boolean

export function countEligibleAhead(idx: EdgeIndex, fen: string, eligible: Eligible): number {
  let n = 0
  for (const f of reachable(idx, fen)) if (eligible(f)) n++
  return n
}

/** Opponent reply for a review line, weighted by how much due work lies behind each reply. */
export function pickReviewReply(
  idx: EdgeIndex,
  fen: string,
  eligible: Eligible,
  rand: () => number = Math.random,
): MoveEdge | null {
  const options = movesFrom(idx, fen)
  const weights = options.map((e) => countEligibleAhead(idx, e.toFen, eligible))
  const total = weights.reduce((a, b) => a + b, 0)
  if (total === 0) return null
  let r = rand() * total
  for (let i = 0; i < options.length; i++) {
    r -= weights[i]
    if (r < 0 && weights[i] > 0) return options[i]
  }
  return options[weights.findLastIndex((w) => w > 0)]
}

export interface ReviewStatus {
  due: number
  new: number
  learned: number
  /** When the next card not yet due becomes due. */
  nextDue: Date | null
}

export function reviewStatus(
  edges: MoveEdge[],
  cards: Map<string, Pick<Card, 'due'>>,
  color: Color,
  now = new Date(),
): ReviewStatus {
  const status: ReviewStatus = { due: 0, new: 0, learned: 0, nextDue: null }
  for (const fen of myPositions(edges, color)) {
    const card = cards.get(fen)
    if (!card) {
      status.new++
      continue
    }
    status.learned++
    if (card.due.getTime() <= now.getTime()) status.due++
    else if (!status.nextDue || card.due < status.nextDue) status.nextDue = card.due
  }
  return status
}
