import { countLeaves, movesFrom, type EdgeIndex, type MoveEdge } from './tree'

/**
 * Choose the opponent's reply. Replies are weighted by how many lines follow
 * them, so every line in the repertoire comes up about equally often.
 */
export function pickOpponentMove(idx: EdgeIndex, fen: string, rand: () => number = Math.random): MoveEdge | null {
  const options = movesFrom(idx, fen)
  if (options.length === 0) return null
  const memo = new Map<string, number>()
  const weights = options.map((e) => countLeaves(idx, e.toFen, memo))
  const total = weights.reduce((a, b) => a + b, 0)
  let r = rand() * total
  for (let i = 0; i < options.length; i++) {
    r -= weights[i]
    if (r < 0) return options[i]
  }
  return options[options.length - 1]
}

/** Your repertoire moves in this position (any of them counts as correct). */
export function expectedMoves(idx: EdgeIndex, fen: string): MoveEdge[] {
  return movesFrom(idx, fen)
}
