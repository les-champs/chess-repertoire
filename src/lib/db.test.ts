import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  addMove,
  addShortcut,
  createFolder,
  createRepertoire,
  db,
  deleteFolder,
  deleteMove,
  folderAncestors,
  folderAt,
  deleteRepertoire,
  deleteShortcut,
  describeBackup,
  exportAll,
  importAll,
  makeMainline,
  renameShortcut,
  restoreMoves,
  restoreRepertoire,
  saveCard,
} from './db'
import { schedule } from './srs'
import { formatLine, playMove, START_FEN } from './chess'
import { indexEdges, movesFrom } from './tree'

async function addLine(repId: number, sans: string[]) {
  let fen = START_FEN
  for (const san of sans) {
    await addMove(repId, fen, san)
    fen = playMove(fen, san)!.fen
  }
}

beforeEach(async () => {
  await db.cards.clear()
  await db.folders.clear()
  await db.moves.clear()
  await db.repertoires.clear()
})

describe('database', () => {
  it('stores moves without duplicates', async () => {
    const rep = await createRepertoire('Caro-Kann', 'black')
    await addLine(rep, ['e4', 'c6', 'd4', 'd5'])
    await addLine(rep, ['e4', 'c6', 'Nc3', 'd5'])
    expect(await db.moves.count()).toBe(6)
  })

  it('deletes a move with its subtree', async () => {
    const rep = await createRepertoire('Caro-Kann', 'black')
    await addLine(rep, ['e4', 'c6', 'd4', 'd5'])
    await addLine(rep, ['e4', 'c6', 'Nc3', 'd5'])
    const d4 = await db.moves.filter((m) => m.san === 'd4').first()
    expect((await deleteMove(rep, d4!.id!)).edges).toHaveLength(2)
    expect((await db.moves.toArray()).map((m) => m.san).sort()).toEqual(['Nc3', 'c6', 'd5', 'e4'])
  })

  it('undoes a deleted move, its subtree and their review cards', async () => {
    const rep = await createRepertoire('Caro-Kann', 'black')
    await addLine(rep, ['e4', 'c6', 'd4', 'd5'])
    const before = (await db.moves.toArray()).map((m) => m.id).sort()
    const d5 = await db.moves.filter((m) => m.san === 'd5').first()
    await saveCard({ ...schedule(undefined, 'learned'), repertoireId: rep, fen: d5!.fromFen })
    const d4 = await db.moves.filter((m) => m.san === 'd4').first()
    const removed = await deleteMove(rep, d4!.id!)
    expect(removed.cards).toHaveLength(1)
    expect(await db.cards.count()).toBe(0)
    await restoreMoves(removed)
    expect((await db.moves.toArray()).map((m) => m.id).sort()).toEqual(before)
    expect(await db.cards.count()).toBe(1)
  })

  it('deleting a repertoire removes only its moves', async () => {
    const a = await createRepertoire('A', 'white')
    const b = await createRepertoire('B', 'black')
    await addLine(a, ['d4', 'd5'])
    await addLine(b, ['e4', 'c5'])
    const snapshot = await deleteRepertoire(a)
    expect(await db.repertoires.count()).toBe(1)
    expect((await db.moves.toArray()).every((m) => m.repertoireId === b)).toBe(true)
    await restoreRepertoire(snapshot!)
    expect((await db.repertoires.toArray()).map((r) => r.name).sort()).toEqual(['A', 'B'])
    expect(await db.moves.where('repertoireId').equals(a).count()).toBe(2)
  })

  it('describes a backup before restoring it', async () => {
    const a = await createRepertoire('A', 'white')
    await addLine(a, ['d4', 'd5'])
    expect(describeBackup(await exportAll())).toMatchObject({ repertoires: 1, moves: 2 })
    expect(() => describeBackup({ hello: 1 })).toThrow()
  })

  it('round-trips through export and import', async () => {
    const rep = await createRepertoire('London', 'white')
    await addLine(rep, ['d4', 'd5', 'Bf4'])
    const backup = JSON.parse(JSON.stringify(await exportAll()))
    await db.moves.clear()
    await db.repertoires.clear()
    await importAll(backup)
    expect(await db.repertoires.count()).toBe(1)
    expect(await db.moves.count()).toBe(3)
  })

  it('rejects files that are not backups', async () => {
    await expect(importAll({ hello: 'world' })).rejects.toThrow()
  })
})

describe('makeMainline', () => {
  it('puts the chosen move first and keeps only one main line', async () => {
    const rep = await createRepertoire('Main line test', 'white')
    await addLine(rep, ['e4'])
    await addLine(rep, ['d4'])
    await addLine(rep, ['c4'])
    const first = async () => movesFrom(indexEdges(await db.moves.where('repertoireId').equals(rep).toArray()), START_FEN).map((e) => e.san)
    expect(await first()).toEqual(['e4', 'd4', 'c4'])

    const c4 = (await db.moves.where('repertoireId').equals(rep).toArray()).find((e) => e.san === 'c4')!
    await makeMainline(c4.id!)
    expect(await first()).toEqual(['c4', 'e4', 'd4'])

    const d4 = (await db.moves.where('repertoireId').equals(rep).toArray()).find((e) => e.san === 'd4')!
    await makeMainline(d4.id!)
    expect(await first()).toEqual(['d4', 'e4', 'c4'])
    expect((await db.moves.where('repertoireId').equals(rep).toArray()).filter((e) => e.main)).toHaveLength(1)
  })
})

describe('folders and shortcuts', () => {
  it('saves, renames and deletes shortcuts in a folder', async () => {
    const rep = await createRepertoire('1. e4', 'white')
    const french = await createFolder(rep, '  French ')
    const scandi = await createFolder(rep, 'Scandinavian')
    await addShortcut(french, 'Winawer', ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4'])
    await addShortcut(french, 'Advance', ['e4', 'e6', 'd4', 'd5', 'e5'])
    let folder = (await db.folders.get(french))!
    expect(folder.name).toBe('French')
    expect(folder.shortcuts.map((s) => s.name)).toEqual(['Winawer', 'Advance'])
    expect((await db.folders.get(scandi))!.order).toBeGreaterThan(folder.order)

    await renameShortcut(french, folder.shortcuts[1].id, 'Advance 3.e5')
    await deleteShortcut(french, folder.shortcuts[0].id)
    folder = (await db.folders.get(french))!
    expect(folder.shortcuts.map((s) => s.name)).toEqual(['Advance 3.e5'])
    expect(folder.shortcuts[0].path).toEqual(['e4', 'e6', 'd4', 'd5', 'e5'])
  })

  it('are removed with their repertoire and kept in backups', async () => {
    const a = await createRepertoire('A', 'white')
    const b = await createRepertoire('B', 'black')
    await addShortcut(await createFolder(a, 'Berlin'), 'Berlin wall', ['e4', 'e5'])
    await createFolder(b, 'Other')

    const backup = JSON.parse(JSON.stringify(await exportAll()))
    await deleteRepertoire(a)
    expect((await db.folders.toArray()).map((f) => f.name)).toEqual(['Other'])

    await importAll(backup)
    expect((await db.folders.toArray()).map((f) => f.name).sort()).toEqual(['Berlin', 'Other'])
  })

  it('nests folders, each opening at the position it was made from', async () => {
    const rep = await createRepertoire('1. e4', 'white')
    const french = await createFolder(rep, 'French', ['e4', 'e6'])
    const winawer = await createFolder(rep, 'Winawer', ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4'], french)
    const deep = await createFolder(rep, 'Poisoned pawn', ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4', 'e5'], winawer)
    const scandi = await createFolder(rep, 'Scandinavian', ['e4', 'd5'])
    const all = await db.folders.toArray()
    expect((await db.folders.get(french))!.path).toEqual(['e4', 'e6'])
    expect(folderAncestors(all, deep).map((f) => f.name)).toEqual(['French', 'Winawer'])

    expect(folderAt(all, ['e4', 'e6', 'd4'])?.name).toBe('French')
    expect(folderAt(all, ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4', 'e5', 'c5'])?.name).toBe('Poisoned pawn')
    expect(folderAt(all, ['d4'])).toBeNull()
    // One without a start yet doesn't own every position.
    expect(folderAt([...all, { repertoireId: rep, name: 'New', order: 9, shortcuts: [], path: [], id: 99 }], ['d4'])).toBeNull()

    const removed = await deleteFolder(french)
    expect(removed.map((f) => f.id).sort()).toEqual([french, winawer, deep].sort())
    expect((await db.folders.toArray()).map((f) => f.id)).toEqual([scandi])
    await db.folders.bulkPut(removed)
    expect(await db.folders.count()).toBe(4)
  })

  it('imports older backups without folders', async () => {
    const rep = await createRepertoire('Old', 'white')
    await createFolder(rep, 'Gone')
    const { folders: _f, ...old } = JSON.parse(JSON.stringify(await exportAll()))
    await importAll({ ...old, version: 2 })
    expect(await db.folders.count()).toBe(0)
    expect(await db.repertoires.count()).toBe(1)
  })
})

describe('formatLine', () => {
  it('writes moves with numbers', () => {
    expect(formatLine(['e4', 'e6', 'd4', 'd5', 'Nc3'])).toBe('1.e4 e6 2.d4 d5 3.Nc3')
    expect(formatLine([])).toBe('')
  })
})
