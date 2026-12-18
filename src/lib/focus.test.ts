import { describe, expect, it } from 'vitest'
import { focusPositions, focusStarts, pickStart, playableStarts, resolveFocus, startFromPath } from './focus'
import { playMove, normalizeFen, START_FEN } from './chess'
import { indexEdges, pathTo, type MoveEdge } from './tree'
import type { Folder } from './db'

function edgesFor(lines: string[][]): MoveEdge[] {
  const out = new Map<string, MoveEdge>()
  for (const line of lines) {
    let fen = START_FEN
    for (const san of line) {
      const p = playMove(fen, san)!
      const fromFen = normalizeFen(fen)
      out.set(`${fromFen}|${san}`, { repertoireId: 1, fromFen, toFen: normalizeFen(p.fen), san })
      fen = p.fen
    }
  }
  return [...out.values()]
}

const winawer = ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4']
const advance = ['e4', 'e6', 'd4', 'd5', 'e5']
const folders: Folder[] = [
  { id: 1, repertoireId: 1, name: 'French', order: 0, shortcuts: [
    { id: 'w', name: 'Winawer', path: winawer },
    { id: 'a', name: 'Advance', path: advance },
  ] },
  { id: 2, repertoireId: 1, name: 'Empty', order: 1, shortcuts: [] },
]
const idx = indexEdges(edgesFor([[...winawer, 'e5'], [...advance, 'c5'], ['e4', 'd5', 'exd5']]))

describe('focus', () => {
  it('starts from the beginning with no focus', () => {
    expect(focusStarts(folders, null).map((s) => s.path)).toEqual([[]])
  })

  it('starts from any position picked on the board', () => {
    expect(focusStarts(folders, { path: advance }).map((s) => s.path)).toEqual([advance])
    expect(resolveFocus(folders, { path: ['e4', 'e5', 'Ke2'] })).toEqual({ path: ['e4', 'e5', 'Ke2'] })
    expect(resolveFocus(folders, { path: ['e5'] })).toBeNull()
  })

  it('starts from every shortcut in a folder, or from one shortcut', () => {
    expect(focusStarts(folders, { folderId: 1 }).map((s) => s.path)).toEqual([winawer, advance])
    expect(focusStarts(folders, { folderId: 1, shortcutId: 'a' }).map((s) => s.path)).toEqual([advance])
    expect(focusStarts(folders, { folderId: 2 })).toEqual([])
  })

  it('starts a folder from its home and everything in the folders inside it', () => {
    const nested: Folder[] = [
      { id: 1, repertoireId: 1, name: 'French', order: 0, path: ['e4', 'e6'], shortcuts: [] },
      { id: 2, repertoireId: 1, name: 'Winawer', order: 1, parentId: 1, path: winawer, shortcuts: [{ id: 'a', name: 'Advance', path: advance }] },
      { id: 3, repertoireId: 1, name: 'Empty', order: 2, shortcuts: [] },
    ]
    expect(focusStarts(nested, { folderId: 1 }).map((s) => s.path)).toEqual([['e4', 'e6'], winawer, advance])
    expect(focusStarts(nested, { folderId: 2 }).map((s) => s.path)).toEqual([winawer, advance])
    expect(focusStarts(nested, { folderId: 3 })).toEqual([])
  })

  it('falls back when the folder or shortcut was deleted', () => {
    expect(resolveFocus(folders, { folderId: 9 })).toBeNull()
    expect(resolveFocus(folders, { folderId: 1, shortcutId: 'gone' })).toEqual({ folderId: 1 })
  })

  it('covers only positions after the starts', () => {
    const french = focusPositions(idx, focusStarts(folders, { folderId: 1 }))
    const scandi = normalizeFen(playMove(START_FEN, 'e4')!.fen)
    expect(french.has(scandi)).toBe(false)
    expect(french.has(normalizeFen(startFromPath(winawer)!.fen))).toBe(true)
  })

  it('skips starts with no moves after them and picks by weight', () => {
    const starts = [startFromPath(winawer)!, startFromPath(['d4'])!, startFromPath(advance)!]
    expect(playableStarts(idx, starts).map((s) => s.path)).toEqual([winawer, advance])
    expect(pickStart(starts, (s) => (s.path === advance ? 1 : 0))?.path).toEqual(advance)
    expect(pickStart(starts, () => 0)).toBeNull()
  })

  it('finds the shortest way to a position in the repertoire', () => {
    const atAdvance = playMove(playMove(playMove(playMove(playMove(START_FEN, 'e4')!.fen, 'e6')!.fen, 'd4')!.fen, 'd5')!.fen, 'e5')!.fen
    expect(pathTo(idx, atAdvance)).toEqual(advance)
    expect(pathTo(idx, START_FEN)).toEqual([])
    expect(pathTo(idx, playMove(START_FEN, 'a4')!.fen)).toBeNull()
  })
})
