import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { addMove, createRepertoire, db, deleteMove, deleteRepertoire, exportAll, importAll } from './db'
import { playMove, START_FEN } from './chess'

async function addLine(repId: number, sans: string[]) {
  let fen = START_FEN
  for (const san of sans) {
    await addMove(repId, fen, san)
    fen = playMove(fen, san)!.fen
  }
}

beforeEach(async () => {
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
    expect(await deleteMove(rep, d4!.id!)).toBe(2)
    expect((await db.moves.toArray()).map((m) => m.san).sort()).toEqual(['Nc3', 'c6', 'd5', 'e4'])
  })

  it('deleting a repertoire removes only its moves', async () => {
    const a = await createRepertoire('A', 'white')
    const b = await createRepertoire('B', 'black')
    await addLine(a, ['d4', 'd5'])
    await addLine(b, ['e4', 'c5'])
    await deleteRepertoire(a)
    expect(await db.repertoires.count()).toBe(1)
    expect((await db.moves.toArray()).every((m) => m.repertoireId === b)).toBe(true)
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
