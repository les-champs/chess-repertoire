import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { parsePgn, pgnToEdges } from './pgn'
import { addMove, createRepertoire, db, mergeMoves, setComment } from './db'
import { START_FEN } from './chess'

// Two chapters, like a Lichess study export: nested side lines, comments with
// clock/arrow commands, NAGs, annotation marks and glued move numbers.
const STUDY = `[Event "Caro-Kann: Advance"]
[Site "https://lichess.org/study/abc"]
[ChapterName "Advance"]
[Result "*"]

1. e4 c6 2. d4 d5 3. e5 { [%cal Gc8f5] The Advance. } 3... Bf5!
( 3... c5 $5 { Sharper. } 4. dxc5 ( 4. c3 Nc6 ) 4... e6 )
4. Nf3 e6 5. Be2 *

[Event "Caro-Kann: Two Knights"]
[ChapterName "Two Knights"]
[Result "*"]

1.e4 c6 2.Nc3 d5 3.Nf3 { [%clk 0:05:00] } Bg4 *
`

describe('parsePgn', () => {
  it('reads every game', () => {
    const games = parsePgn(STUDY)
    expect(games).toHaveLength(2)
    expect(games[0].headers.ChapterName).toBe('Advance')
  })

  it('attaches side lines as alternatives to the right move', () => {
    const [game] = parsePgn(STUDY)
    // 1.e4 c6 2.d4 d5 3.e5 -> children are Bf5 (main) and c5 (side line)
    let node = game.moves[0]
    for (let i = 0; i < 4; i++) node = node.children[0]
    expect(node.san).toBe('e5')
    expect(node.children.map((n) => n.san)).toEqual(['Bf5', 'c5'])
    const c5 = node.children[1]
    expect(c5.children.map((n) => n.san)).toEqual(['dxc5', 'c3'])
    expect(c5.children[0].children.map((n) => n.san)).toEqual(['e6'])
    expect(c5.children[1].children.map((n) => n.san)).toEqual(['Nc6'])
  })

  it('keeps comments but strips lichess commands', () => {
    const [game, game2] = parsePgn(STUDY)
    let node = game.moves[0]
    for (let i = 0; i < 4; i++) node = node.children[0]
    expect(node.comment).toBe('The Advance.')
    expect(node.children[1].comment).toBe('Sharper.')
    // A comment that was only a clock reading disappears.
    expect(game2.moves[0].children[0].children[0].children[0].children[0].comment).toBeUndefined()
  })

  it('handles castling written with zeros and annotation marks', () => {
    const [game] = parsePgn('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. 0-0!? Nf6 1-0')
    let node = game.moves[0]
    for (let i = 0; i < 6; i++) node = node.children[0]
    expect(node.san).toBe('O-O')
  })
})

describe('pgnToEdges', () => {
  it('turns a study into deduplicated moves', () => {
    const { edges, games, warnings } = pgnToEdges(STUDY, 1)
    expect(games).toBe(2)
    expect(warnings).toEqual([])
    // Chapter 1: e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 (9) + c5 dxc5 e6 c3 Nc6 (5) = 14
    // Chapter 2 shares e4 c6, adds Nc3 d5 Nf3 Bg4 (4) = 18
    expect(edges).toHaveLength(18)
    expect(edges.find((e) => e.san === 'Bf5')).toBeDefined()
  })

  it('reports illegal moves and keeps the rest', () => {
    const { edges, warnings } = pgnToEdges('1. e4 e5 2. Nf3 Nf3 3. Bb5 *', 1)
    expect(edges.map((e) => e.san)).toEqual(['e4', 'e5', 'Nf3'])
    expect(warnings[0]).toMatch(/couldn't play 2\.\.\.Nf3 after 1\. e4 e5 2\. Nf3;/)
  })

  it('shortens long lines in warnings', () => {
    const { warnings } = pgnToEdges('1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Bf5 5. Ng3 Bg6 6. Bxg6 *', 1)
    expect(warnings[0]).toContain('after … 3. Nc3 dxe4 4. Nxe4 Bf5 5. Ng3 Bg6;')
  })

  it('skips games that start from a custom position', () => {
    const pgn = '[FEN "8/8/8/8/8/8/4K3/k7 w - - 0 1"]\n[SetUp "1"]\n\n1. Kd3 *'
    const { edges, warnings } = pgnToEdges(pgn, 1)
    expect(edges).toEqual([])
    expect(warnings[0]).toMatch(/custom position/)
  })

  it('says so when there are no moves', () => {
    expect(pgnToEdges('just some text that is not a pgn [', 1).edges).toEqual([])
    expect(pgnToEdges('', 1).warnings).toEqual(['No moves found in that PGN.'])
  })
})

describe('mergeMoves', () => {
  beforeEach(async () => {
    await db.moves.clear()
    await db.repertoires.clear()
  })

  it('adds new moves, keeps existing ones and never overwrites notes', async () => {
    const rep = await createRepertoire('Caro', 'black')
    const e4 = await addMove(rep, START_FEN, 'e4')
    await setComment(e4.id!, 'My own note')

    const { edges } = pgnToEdges('1. e4 { Imported note } c6 { Solid } 2. d4 *', rep)
    const result = await mergeMoves(rep, edges)
    expect(result).toEqual({ added: 2, alreadyThere: 1, notesAdded: 0, marksAdded: 0 })

    const all = await db.moves.toArray()
    expect(all.find((m) => m.san === 'e4')!.comment).toBe('My own note')
    expect(all.find((m) => m.san === 'c6')!.comment).toBe('Solid')

    // Importing the same thing again changes nothing.
    expect(await mergeMoves(rep, pgnToEdges('1. e4 c6 2. d4 *', rep).edges)).toEqual({
      added: 0,
      alreadyThere: 3,
      notesAdded: 0,
      marksAdded: 0,
    })
  })
})
