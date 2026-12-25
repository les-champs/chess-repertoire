import { useMemo } from 'react'
import type { PlayedMove } from './chess'
import type { Folder } from './db'
import { fenBefore, linesFrom, namesByPath, playPath, withTried, type Cell } from './lines'
import { movesFrom, type EdgeIndex } from './tree'

interface Args {
  repertoireId: number
  idx: EdgeIndex
  folders: Folder[]
  /** The open opening, and the moves it starts with (undefined: it has no start yet). */
  openId: number | undefined
  home: string | undefined
  /** The moves on the board, and how many of them are in the repertoire. */
  played: PlayedMove[]
  saved: number
  /** A move whose line is being given a name: it starts a line already. */
  naming: number | null
}

/** The open opening as it's written in the sheet, with the moves being tried in their place. */
export function useSheet({ repertoireId, idx, folders, openId, home, played, saved, naming }: Args) {
  const names = useMemo(() => namesByPath(folders, openId), [folders, openId])
  return useMemo(() => {
    const tried = withTried(idx, played, saved, repertoireId)
    const nameOf = ({ path, edge }: Cell) => edge.name ?? names.get(path.join(' ')) ?? (edge.id === naming ? '' : null)
    const start = home == null ? null : home ? home.split(' ') : []
    // An opening without a start yet shows just the moves on the board.
    const moves = start ? playPath(start) : played
    const way = moves.map((p, i): Cell => {
      const at = fenBefore(moves, i)
      const edge = movesFrom(tried.idx, at).find((e) => e.san === p.san)
      return { path: moves.slice(0, i + 1).map((m) => m.san), edge: edge ?? { id: -1000 - i, repertoireId, fromFen: at, toFen: p.fen, san: p.san } }
    })
    return { way, lines: start ? linesFrom(tried.idx, start, nameOf) : [], last: tried.last ?? null }
  }, [idx, played, saved, repertoireId, names, naming, home])
}
