import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import { reviewStatus, type ReviewStatus } from './review'
import type { MoveEdge } from './tree'
import { useNow } from './useNow'

export interface Summary {
  moves: number
  status: ReviewStatus
}

/** Move count and review status (due, new, learned) for every repertoire. */
export function useSummaries(): Map<number, Summary> | undefined {
  const data = useLiveQuery(() => Promise.all([db.repertoires.toArray(), db.moves.toArray(), db.cards.toArray()]), [])
  const now = useNow()
  return useMemo(() => {
    if (!data) return undefined
    const [reps, moves, cards] = data
    const out = new Map<number, Summary>()
    for (const r of reps) {
      const edges: MoveEdge[] = moves.filter((m) => m.repertoireId === r.id)
      const cardMap = new Map(cards.filter((c) => c.repertoireId === r.id).map((c) => [c.fen, c]))
      out.set(r.id!, { moves: edges.length, status: reviewStatus(edges, cardMap, r.color, now) })
    }
    return out
  }, [data, now])
}
