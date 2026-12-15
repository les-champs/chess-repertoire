import { describe, expect, it } from 'vitest'
import { normalizeFen, playMove, START_FEN } from './chess'
import { countLeaves, edgesRemovedByDeleting, findUnreachable, indexEdges, movesFrom, type MoveEdge } from './tree'
import { pickOpponentMove } from './drill'

/** Build edges from lines of SAN moves, the same way the app stores them. */
function build(lines: string[][]): MoveEdge[] {
  const edges: MoveEdge[] = []
  let id = 1
  for (const line of lines) {
    let fen = START_FEN
    for (const san of line) {
      const played = playMove(fen, san)
      if (!played) throw new Error(`illegal ${san}`)
      const fromFen = normalizeFen(fen)
      if (!edges.some((e) => e.fromFen === fromFen && e.san === played.san)) {
        edges.push({ id: id++, repertoireId: 1, fromFen, toFen: normalizeFen(played.fen), san: played.san })
      }
      fen = played.fen
    }
  }
  return edges
}

describe('normalizeFen', () => {
  it('drops move counters and an unusable en passant square', () => {
    const after = playMove(START_FEN, 'e4')!.fen
    expect(normalizeFen(after)).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -')
  })

  it('keeps the en passant square when the capture is possible', () => {
    let fen = START_FEN
    for (const san of ['e4', 'a6', 'e5', 'd5']) fen = playMove(fen, san)!.fen
    expect(normalizeFen(fen).endsWith(' d6')).toBe(true)
  })
})

describe('transpositions', () => {
  it('different move orders reach the same position key', () => {
    const edges = build([
      ['e4', 'e5', 'Nf3'],
      ['Nf3', 'e5', 'e4'],
    ])
    const ends = edges.filter((e) => e.san === 'Nf3' || e.san === 'e4').map((e) => e.toFen)
    const fromA = edges.find((e) => e.san === 'Nf3' && e.fromFen !== normalizeFen(START_FEN))!.toFen
    const fromB = edges.find((e) => e.san === 'e4' && e.fromFen !== normalizeFen(START_FEN))!.toFen
    expect(fromA).toBe(fromB)
    expect(ends.length).toBe(4)
  })
})

describe('deleting', () => {
  const edges = build([
    ['e4', 'c6', 'd4', 'd5'],
    ['e4', 'c6', 'Nc3', 'd5'],
  ])

  it('removes the move and everything only reachable through it', () => {
    const d4 = edges.find((e) => e.san === 'd4')!
    const removed = edgesRemovedByDeleting(edges, d4).map((e) => e.san)
    expect(removed).toEqual(['d4', 'd5'])
  })

  it('keeps positions still reachable another way', () => {
    const withTransposition = build([
      ['e4', 'e5', 'Nf3', 'Nc6'],
      ['Nf3', 'e5', 'e4', 'Nc6'],
    ])
    const firstNf3 = withTransposition.find((e) => e.san === 'Nf3' && e.fromFen === normalizeFen(START_FEN))!
    const removed = edgesRemovedByDeleting(withTransposition, firstNf3).map((e) => e.san)
    // 1.Nf3 e5 2.e4 goes; ...Nc6 stays because 1.e4 e5 2.Nf3 still reaches it
    expect(removed).toEqual(['Nf3', 'e5', 'e4'])
  })

  it('findUnreachable is empty for a connected tree', () => {
    expect(findUnreachable(edges)).toEqual([])
  })
})

describe('drill helpers', () => {
  const edges = build([
    ['e4', 'c6', 'd4', 'd5', 'e5'],
    ['e4', 'c6', 'd4', 'd5', 'Nc3'],
    ['e4', 'c6', 'd4', 'd5', 'exd5'],
    ['e4', 'c6', 'Nf3', 'd5'],
  ])
  const idx = indexEdges(edges)

  it('counts line endings', () => {
    expect(countLeaves(idx, START_FEN)).toBe(4)
  })

  it('weights opponent replies by the number of lines after them', () => {
    let fen = START_FEN
    for (const san of ['e4', 'c6']) fen = playMove(fen, san)!.fen
    // d4 has 3 lines, Nf3 has 1: rand < 0.75 picks d4
    expect(pickOpponentMove(idx, fen, () => 0.7)!.san).toBe('d4')
    expect(pickOpponentMove(idx, fen, () => 0.8)!.san).toBe('Nf3')
  })

  it('returns no reply at the end of a line', () => {
    let fen = START_FEN
    for (const san of ['e4', 'c6', 'Nf3', 'd5']) fen = playMove(fen, san)!.fen
    expect(pickOpponentMove(idx, fen)).toBeNull()
    expect(movesFrom(idx, fen)).toEqual([])
  })
})

describe('playMove', () => {
  it('auto-promotes to a queen when dragging a pawn to the last rank', () => {
    const fen = '8/P7/8/8/8/8/8/k6K w - - 0 1'
    expect(playMove(fen, { from: 'a7', to: 'a8' })!.san).toBe('a8=Q+')
  })

  it('rejects illegal moves', () => {
    expect(playMove(START_FEN, { from: 'e2', to: 'e5' })).toBeNull()
  })
})
