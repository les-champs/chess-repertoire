import { Chess, type Square } from 'chess.js'

export type Color = 'white' | 'black'

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

/**
 * Reduce a FEN to the parts that identify a position (pieces, side to move,
 * castling rights, en passant). Move counters are dropped and the en passant
 * square is kept only when an en passant capture is actually possible, so
 * different move orders reaching the same position get the same key.
 */
export function normalizeFen(fen: string): string {
  const [board, turn = 'w', castling = '-', ep = '-'] = fen.trim().split(/\s+/)
  let epSquare = ep
  if (ep !== '-') {
    const chess = new Chess(`${board} ${turn} ${castling} ${ep} 0 1`)
    const canCapture = chess.moves({ verbose: true }).some((m) => m.flags.includes('e'))
    if (!canCapture) epSquare = '-'
  }
  return `${board} ${turn} ${castling} ${epSquare}`
}

export function sideToMove(fen: string): Color {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white'
}

export interface PlayedMove {
  san: string
  from: string
  to: string
  /** Full FEN after the move. */
  fen: string
}

/** Play a move (SAN, or from/to squares) from a full FEN. Returns null if illegal. */
export function playMove(fen: string, move: string | { from: string; to: string }): PlayedMove | null {
  const attempts =
    typeof move === 'string' ? [move] : [{ from: move.from, to: move.to }, { ...move, promotion: 'q' }]
  for (const attempt of attempts) {
    const chess = new Chess(fen)
    try {
      const m = chess.move(attempt)
      return { san: m.san, from: m.from, to: m.to, fen: chess.fen() }
    } catch {
      // illegal; try the next form (e.g. with promotion)
    }
  }
  return null
}

export function legalTargets(fen: string, from: string): string[] {
  return new Chess(fen).moves({ square: from as Square, verbose: true }).map((m) => m.to)
}

/** Label like "1." for White's move or "1..." for Black's, given the ply index (0 = White's first move). */
export function moveNumberLabel(ply: number, forceBlackNumber = false): string {
  const n = Math.floor(ply / 2) + 1
  if (ply % 2 === 0) return `${n}.`
  return forceBlackNumber ? `${n}...` : ''
}

export function isGameOver(fen: string): boolean {
  return new Chess(fen).isGameOver()
}

/** A line written out with move numbers, e.g. "1.e4 e6 2.d4 d5". */
export function formatLine(path: string[]): string {
  return path.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}.${san}` : san)).join(' ')
}
