import { describe, expect, it } from 'vitest'
import { homeOf, linesFrom, looseShortcuts, namesByPath, playPath, runName, savedAlong, withTried, isTried, type Cell } from './lines'
import type { Folder } from './db'
import { normalizeFen, START_FEN } from './chess'
import { indexEdges, type MoveEdge } from './tree'

/** Moves for some lines, each written out from the start; shared moves are stored once. */
function edgesFor(...lines: string[]): MoveEdge[] {
  const out: MoveEdge[] = []
  for (const line of lines) {
    const played = playPath(line.split(' '))
    played.forEach((p, i) => {
      const fromFen = normalizeFen(played[i - 1]?.fen ?? START_FEN)
      if (out.some((e) => e.fromFen === fromFen && e.san === p.san)) return
      out.push({ id: out.length + 1, repertoireId: 1, fromFen, toFen: normalizeFen(p.fen), san: p.san })
    })
  }
  return out
}
const sans = (cells: Cell[]) => cells.map((c) => c.edge.san).join(' ')
const none = () => null
const folder = (f: Partial<Folder>): Folder => ({ id: 1, repertoireId: 1, name: 'F', order: 0, shortcuts: [], ...f })

describe('an opening as lines', () => {
  const idx = indexEdges(edgesFor('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O b5 Bb3', 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O', 'e4 c5 Nf3'))
  const spanish = 'e4 e5 Nf3 Nc6 Bb5'.split(' ')

  it('runs each line down its main line, with side lines after it, and only from where the opening starts', () => {
    const lines = linesFrom(idx, spanish, none)
    expect(lines.map((l) => sans(l.cells))).toEqual(['a6 Ba4 Nf6 O-O Be7', 'b5 Bb3', 'Nf6 O-O'])
    expect(lines[1].cells[0].path).toEqual([...spanish, 'a6', 'Ba4', 'Nf6', 'O-O', 'b5'])
  })

  it('starts a new line at a named move, even on the main line', () => {
    const lines = linesFrom(idx, spanish, (c) => (c.edge.san === 'Be7' ? 'Closed' : null))
    expect(lines.map((l) => [l.name, sans(l.cells)])).toEqual([['', 'a6 Ba4 Nf6 O-O'], ['Closed', 'Be7'], ['', 'b5 Bb3'], ['', 'Nf6 O-O']])
  })

  it('writes every move once, even where move orders meet', () => {
    const edges = edgesFor('d4 Nf6 c4 e6 Nc3 Bb4', 'c4 Nf6 d4 e6', 'd4 e6 c4 Nf6')
    const lines = linesFrom(indexEdges(edges), [], none)
    const ids = lines.flatMap((l) => l.cells.map((c) => c.edge.id))
    expect([...ids].sort((a, b) => a! - b!)).toEqual(edges.map((e) => e.id))
    expect(lines.filter((l) => l.joins).map((l) => sans(l.cells))).toEqual(['e6 c4 Nf6', 'c4 Nf6 d4'])
  })

  it('ends when moves repeat', () => {
    const lines = linesFrom(indexEdges(edgesFor('Nf3 Nf6 Ng1 Ng8')), [], none)
    expect(lines.map((l) => sans(l.cells))).toEqual(['Nf3 Nf6 Ng1 Ng8'])
  })
})

describe('trying moves', () => {
  const idx = indexEdges(edgesFor('e4 e5 Nf3 Nc6'))

  it('shows them where they would go, without touching the repertoire', () => {
    const played = playPath('e4 e5 Bc4 Nf6'.split(' '))
    const saved = savedAlong(idx, played)
    expect(saved.map((e) => e.san)).toEqual(['e4', 'e5'])
    const tried = withTried(idx, played, saved.length, 1)
    const lines = linesFrom(tried.idx, ['e4'], none)
    expect(lines.map((l) => [sans(l.cells), l.cells.some((c) => isTried(c.edge))])).toEqual([['e5 Nf3 Nc6', false], ['Bc4 Nf6', true]])
    expect(tried.last!.san).toBe('Nf6')
    expect(linesFrom(idx, ['e4'], none)).toHaveLength(1)
  })

  it('names them for the Add key', () => {
    expect(runName(11, ['Bc5', 'c3'])).toBe('6…Bc5 7.c3')
    expect(runName(0, ['e4', 'e5', 'Nf3', 'Nc6'])).toBe('1.e4 e5 2.Nf3 Nc6')
    expect(runName(0, ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])).toBe('1.e4 e5 2.Nf3 and 2 more')
  })
})

describe('openings and names', () => {
  it('starts an older folder where its saved positions part ways', () => {
    const f = folder({ shortcuts: [{ id: 'a', name: 'Advance', path: ['e4', 'c6', 'd4', 'd5', 'e5'] }, { id: 'b', name: 'Exchange', path: ['e4', 'c6', 'd4', 'd5', 'exd5'] }] })
    expect(homeOf(f, [f])).toEqual(['e4', 'c6', 'd4', 'd5'])
    expect(homeOf(folder({ path: ['e4'] }), [])).toEqual(['e4'])
    expect(homeOf(folder({}), [])).toBeNull()
  })

  it('names lines after saved positions and the openings that start there', () => {
    const outer = folder({ id: 1, name: 'French', path: ['e4', 'e6'], shortcuts: [{ id: 'a', name: 'Tarrasch', path: ['e4', 'e6', 'd4', 'd5', 'Nd2'] }] })
    const inner = folder({ id: 2, name: 'Winawer', path: ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4'], parentId: 1 })
    expect([...namesByPath([outer, inner], 1).values()]).toEqual(['Winawer', 'Tarrasch'])
  })

  it('finds the saved positions that no line starts at, so they can be listed elsewhere', () => {
    const idx = indexEdges(edgesFor('e4 e5 Nf3 Nc6 Bb5 a6 Ba4', 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O'))
    const at = (id: string, path: string) => ({ id, name: id, path: path.split(' ') })
    const f = folder({ path: 'e4 e5 Nf3 Nc6 Bb5'.split(' '), shortcuts: [at('Berlin', 'e4 e5 Nf3 Nc6 Bb5 Nf6'), at('Start', 'e4 e5 Nf3 Nc6 Bb5'), at('Gone', 'e4 e5 Nf3 Nc6 Bb5 d6')] })
    const names = namesByPath([f], f.id)
    const lines = linesFrom(idx, f.path!, (c) => names.get(c.path.join(' ')) ?? null)
    expect(looseShortcuts(f.shortcuts, lines).map((s) => s.name)).toEqual(['Start', 'Gone'])
  })
})
