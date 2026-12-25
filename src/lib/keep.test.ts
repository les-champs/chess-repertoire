import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { addShortcut, changeMoves, createFolder, createRepertoire, db, exportAll, importAll, keepMoves, nameLine, setMark, undoKept } from './db'
import { playPath } from './lines'
import { START_FEN } from './chess'
import { indexEdges, movesFrom } from './tree'
import { pushUndo, undoLast } from './undo'

let rep: number
const all = () => db.moves.where('repertoireId').equals(rep).toArray()
const sansAt = async (path: string[]) => movesFrom(indexEdges(await all()), playPath(path).at(-1)?.fen ?? START_FEN).map((e) => e.san)

beforeEach(async () => {
  await Promise.all([db.cards.clear(), db.folders.clear(), db.moves.clear(), db.repertoires.clear()])
  rep = await createRepertoire('1. e4', 'white')
})

describe('keeping tried moves', () => {
  it('adds the whole run at once, and undo takes back only what it added', async () => {
    await keepMoves(rep, START_FEN, ['e4', 'e5'])
    const before = await all()
    const kept = await keepMoves(rep, START_FEN, ['e4', 'e5', 'Nf3', 'Nc6'])
    expect(await all()).toHaveLength(4)
    await undoKept(kept)
    expect(await all()).toEqual(before)
  })

  it('replaces your main move and what followed it, and keeps your other moves', async () => {
    await keepMoves(rep, START_FEN, ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])
    await keepMoves(rep, START_FEN, ['e4', 'e5', 'Bc4'])
    const before = await all()
    const kept = await keepMoves(rep, playPath(['e4', 'e5'])[1].fen, ['d4', 'exd4'], true)
    expect(await sansAt(['e4', 'e5'])).toEqual(['d4', 'Bc4'])
    expect((await all()).map((e) => e.san).sort()).toEqual(['Bc4', 'd4', 'e4', 'e5', 'exd4'])
    await undoKept(kept)
    expect(await all()).toEqual(before)
    expect(await sansAt(['e4', 'e5'])).toEqual(['Nf3', 'Bc4'])
  })

  it('adds nothing at all when a move in the run is illegal', async () => {
    await expect(keepMoves(rep, START_FEN, ['e4', 'e4'])).rejects.toThrow()
    expect(await all()).toHaveLength(0)
  })
})

describe('names and undo', () => {
  it('keeps one name per line, on the move, and it survives a backup', async () => {
    await keepMoves(rep, START_FEN, ['e4', 'c5'])
    const folder = await createFolder(rep, 'Open games', ['e4'])
    await addShortcut(folder, 'Old name', ['e4', 'c5'])
    const c5 = (await all()).find((e) => e.san === 'c5')!
    await nameLine(rep, c5.id!, ['e4', 'c5'], ' Sicilian ')
    expect((await db.moves.get(c5.id!))!.name).toBe('Sicilian')
    expect((await db.folders.get(folder))!.shortcuts).toEqual([])
    await importAll(JSON.parse(JSON.stringify(await exportAll())))
    expect((await db.moves.get(c5.id!))!.name).toBe('Sicilian')
  })

  it('takes changes back newest first', async () => {
    await keepMoves(rep, START_FEN, ['e4'])
    const [e4] = await all()
    pushUndo(await changeMoves([e4.id!], () => setMark(e4.id!, '?')))
    pushUndo(await changeMoves([e4.id!], () => setMark(e4.id!, '??')))
    await undoLast()
    expect((await all())[0].mark).toBe('?')
    await undoLast()
    expect(await all()).toEqual([e4])
    expect(await undoLast()).toBe(false)
  })
})
