import { pvToSan, shortScore, type EngineLine } from './engine'
import { totalGames, type ExplorerResult } from './explorer'
import type { MoveEdge } from './tree'

/** One row of the moves table: how often a move is played, how it scores, and whether you have it. */
export interface MoveRow {
  san: string
  white: number
  draws: number
  black: number
  games: number
  /** Share of the games here, 0..1. */
  share: number
  /** Your stored move, if you have it. */
  edge?: MoveEdge
  /** A common reply with nothing prepared. */
  gap: boolean
  score: string
  best: boolean
  /** How the engine goes on after it. */
  after: string[]
}

/** A reply played in at least this share of games counts as one to prepare for. */
export const GAP_SHARE = 0.05

/**
 * Games and engine in one list: the played moves first, most played on top, then
 * yours and the engine's that no one played. Yours and the engine's best always fit.
 */
export function moveRows({ games, prepared, engine, fen, opponentToMove, max }: {
  games?: ExplorerResult
  prepared: MoveEdge[]
  engine: EngineLine[]
  fen: string
  opponentToMove: boolean
  max: number
}): MoveRow[] {
  const total = games ? totalGames(games) : 0
  const lines = new Map<string, { score: string; after: string[] }>()
  let best: string | undefined
  for (const l of engine) {
    const [san, ...after] = pvToSan(fen, l.pv, 9)
    if (!san || lines.has(san)) continue
    lines.set(san, { score: shortScore(l), after })
    best ??= san
  }
  const played = new Map((games?.moves ?? []).map((m) => [m.san, m]))
  const all = [...new Set([...played.keys(), ...prepared.map((e) => e.san), ...lines.keys()])].map((san): MoveRow => {
    const m = played.get(san)
    const count = m ? totalGames(m) : 0
    const share = total ? count / total : 0
    const edge = prepared.find((e) => e.san === san)
    return {
      san,
      white: m?.white ?? 0,
      draws: m?.draws ?? 0,
      black: m?.black ?? 0,
      games: count,
      share,
      edge,
      gap: opponentToMove && !edge && share >= GAP_SHARE,
      score: lines.get(san)?.score ?? '',
      best: san === best,
      after: lines.get(san)?.after ?? [],
    }
  })
  const must = all.filter((r) => r.edge || r.best)
  const rest = all.filter((r) => !must.includes(r)).slice(0, Math.max(0, max - must.length))
  return all.filter((r) => must.includes(r) || rest.includes(r))
}

export function shortCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 10_000) return `${Math.round(n / 1000)}k`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(n)
}

export function shortShare(share: number): string {
  return share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`
}
