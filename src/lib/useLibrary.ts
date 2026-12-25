import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Folder, type Repertoire } from './db'
import { focusPositions, focusStarts, type Focus } from './focus'
import { homeOf } from './lines'
import { reviewStatus } from './review'
import type { CardRecord } from './srs'
import { indexEdges, type EdgeIndex, type MoveEdge } from './tree'
import { useNow } from './useNow'

/** A repertoire with everything in it, and how much is due in each of its openings. */
export interface Shelf {
  repertoire: Repertoire
  edges: MoveEdge[]
  idx: EdgeIndex
  folders: Folder[]
  cards: Map<string, CardRecord>
  due: number
  dueIn: Map<number, number>
}

function byRepertoire<T extends { repertoireId: number }>(rows: T[]): Map<number, T[]> {
  const out = new Map<number, T[]>()
  for (const r of rows) {
    const list = out.get(r.repertoireId)
    if (list) list.push(r)
    else out.set(r.repertoireId, [r])
  }
  return out
}

/** All repertoires, by name. Undefined until they have loaded. */
export function useLibrary(): Shelf[] | undefined {
  const data = useLiveQuery(
    () => Promise.all([db.repertoires.orderBy('name').toArray(), db.moves.toArray(), db.cards.toArray(), db.folders.toArray()]),
    [],
  )
  const now = useNow()
  const shelves = useMemo(() => {
    if (!data) return undefined
    const [reps, moves, cards, folders] = data
    const [m, c, f] = [byRepertoire(moves), byRepertoire(cards), byRepertoire(folders)]
    return reps.map((repertoire) => {
      const edges = m.get(repertoire.id!) ?? []
      const idx = indexEdges(edges)
      const mine = (f.get(repertoire.id!) ?? []).sort((a, b) => a.order - b.order)
      const scope = (focus: Focus) => focusPositions(idx, focusStarts(mine, focus))
      return {
        repertoire,
        edges,
        idx,
        folders: mine,
        cards: new Map((c.get(repertoire.id!) ?? []).map((x) => [x.fen, x])),
        scopes: new Map(mine.map((x) => [x.id!, homeOf(x, mine) ? scope({ folderId: x.id! }) : new Set<string>()])),
      }
    })
  }, [data])
  // Only the counting depends on the time.
  return useMemo(
    () =>
      shelves?.map(({ scopes, ...s }) => {
        const count = (edges: MoveEdge[]) => reviewStatus(edges, s.cards, s.repertoire.color, now).due
        return { ...s, due: count(s.edges), dueIn: new Map([...scopes].map(([id, scope]) => [id, count(s.edges.filter((e) => scope.has(e.fromFen)))])) }
      }),
    [shelves, now],
  )
}
