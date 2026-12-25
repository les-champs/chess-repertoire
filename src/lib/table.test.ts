import { describe, expect, it } from 'vitest'
import { START_FEN } from './chess'
import { moveRows } from './table'
import type { MoveEdge } from './tree'

const move = (san: string, uci: string, n: number) => ({ san, uci, white: n, draws: 0, black: 0 })
const games = { white: 100, draws: 0, black: 0, opening: null, moves: [move('e4', 'e2e4', 60), move('d4', 'd2d4', 30), move('Nf3', 'g1f3', 7), move('b3', 'b2b3', 3)] }
const edge = (san: string): MoveEdge => ({ id: 1, repertoireId: 1, fromFen: '', toFen: '', san })

describe('the moves table', () => {
  it('puts games and engine in one list and flags common replies with nothing prepared', () => {
    const rows = moveRows({ games, prepared: [edge('e4')], engine: [{ multipv: 1, depth: 10, cp: 34, pv: ['d2d4', 'd7d5'] }], fen: START_FEN, opponentToMove: true, max: 8 })
    expect(rows.map((r) => r.san)).toEqual(['e4', 'd4', 'Nf3', 'b3'])
    expect(rows.filter((r) => r.gap).map((r) => r.san)).toEqual(['d4', 'Nf3'])
    expect(rows[1]).toMatchObject({ score: '+0.3', best: true, after: ['d5'] })
  })

  it("always has room for your moves and the engine's best", () => {
    const rows = moveRows({ games, prepared: [edge('b3'), edge('a3')], engine: [{ multipv: 1, depth: 10, cp: 0, pv: ['c2c4'] }], fen: START_FEN, opponentToMove: false, max: 4 })
    expect(rows.map((r) => r.san)).toEqual(['e4', 'b3', 'a3', 'c4'])
    expect(rows.some((r) => r.gap)).toBe(false)
  })
})
