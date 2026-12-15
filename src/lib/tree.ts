import { normalizeFen, START_FEN } from './chess'

/** One move in a repertoire: from one position to another. Positions are normalized FENs. */
export interface MoveEdge {
  id?: number
  repertoireId: number
  fromFen: string
  toFen: string
  san: string
  comment?: string
}

export type EdgeIndex = Map<string, MoveEdge[]>

export function indexEdges(edges: MoveEdge[]): EdgeIndex {
  const idx: EdgeIndex = new Map()
  for (const e of edges) {
    const list = idx.get(e.fromFen)
    if (list) list.push(e)
    else idx.set(e.fromFen, [e])
  }
  return idx
}

/** Moves stored for a position (accepts a full or normalized FEN). */
export function movesFrom(idx: EdgeIndex, fen: string): MoveEdge[] {
  return idx.get(normalizeFen(fen)) ?? []
}

/** Edges that can no longer be reached from the starting position. */
export function findUnreachable(edges: MoveEdge[], startFen = START_FEN): MoveEdge[] {
  const idx = indexEdges(edges)
  const start = normalizeFen(startFen)
  const seen = new Set([start])
  const reached = new Set<MoveEdge>()
  const queue = [start]
  while (queue.length) {
    const fen = queue.shift()!
    for (const e of idx.get(fen) ?? []) {
      reached.add(e)
      if (!seen.has(e.toFen)) {
        seen.add(e.toFen)
        queue.push(e.toFen)
      }
    }
  }
  return edges.filter((e) => !reached.has(e))
}

/**
 * Everything that would be removed by deleting one move: the move itself plus
 * any moves after it that are no longer reachable by another move order.
 */
export function edgesRemovedByDeleting(edges: MoveEdge[], target: MoveEdge): MoveEdge[] {
  const remaining = edges.filter((e) => e !== target && (target.id == null || e.id !== target.id))
  return [target, ...findUnreachable(remaining)]
}

/** Number of line endings below a position; used to pick lines evenly when drilling. */
export function countLeaves(
  idx: EdgeIndex,
  fen: string,
  memo = new Map<string, number>(),
  onPath = new Set<string>(),
): number {
  const key = normalizeFen(fen)
  const cached = memo.get(key)
  if (cached != null) return cached
  const children = idx.get(key) ?? []
  if (children.length === 0) return 1
  onPath.add(key)
  let total = 0
  for (const e of children) {
    if (onPath.has(e.toFen)) continue // cycle: don't loop forever
    total += countLeaves(idx, e.toFen, memo, onPath)
  }
  onPath.delete(key)
  const result = Math.max(total, 1)
  memo.set(key, result)
  return result
}
