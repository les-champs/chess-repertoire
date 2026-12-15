import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Arrow } from 'react-chessboard'
import { Board } from '../components/Board'
import { MoveTree } from '../components/MoveTree'
import { ImportPanel } from '../components/ImportPanel'
import { EnginePanel } from '../components/EnginePanel'
import { ExplorerPanel } from '../components/ExplorerPanel'
import { isGameOver, moveNumberLabel, playMove, sideToMove, START_FEN, type PlayedMove } from '../lib/chess'
import { addMove, db, deleteMove, setComment, type Repertoire } from '../lib/db'
import { edgesRemovedByDeleting, indexEdges, movesFrom } from '../lib/tree'
import type { ExplorerSource } from '../lib/explorer'
import { useEngine } from '../lib/useEngine'
import { useStoredState } from '../lib/useStoredState'

const MY_ARROW = 'rgba(32, 140, 80, 0.8)'
const THEIR_ARROW = 'rgba(214, 120, 30, 0.75)'
const ENGINE_ARROW = 'rgba(60, 120, 220, 0.75)'

export function Builder({ repertoire }: { repertoire: Repertoire }) {
  const repId = repertoire.id!
  const edges = useLiveQuery(() => db.moves.where('repertoireId').equals(repId).toArray(), [repId])
  const idx = useMemo(() => indexEdges(edges ?? []), [edges])
  const [path, setPath] = useState<string[]>([])
  const [flipped, setFlipped] = useState(false)
  // null = follow the default (open while the repertoire is empty)
  const [importOpen, setImportOpen] = useState<boolean | null>(null)
  const showImport = importOpen ?? edges?.length === 0
  // Analysis panels stay open or closed between visits.
  const [engineOn, setEngineOn] = useStoredState('panel-engine', false)
  const [explorerOn, setExplorerOn] = useStoredState('panel-explorer', false)
  const [explorerSource, setExplorerSource] = useStoredState<ExplorerSource>('explorer-source', 'masters')

  // Positions along the current path.
  const played = useMemo(() => {
    const out: PlayedMove[] = []
    let fen = START_FEN
    for (const san of path) {
      const p = playMove(fen, san)
      if (!p) break
      out.push(p)
      fen = p.fen
    }
    return out
  }, [path])
  const fen = played.at(-1)?.fen ?? START_FEN
  const prevFen = played.at(-2)?.fen ?? START_FEN
  const mine = sideToMove(fen) === repertoire.color
  const options = movesFrom(idx, fen)
  const currentEdge = played.length ? movesFrom(idx, prevFen).find((e) => e.san === path.at(-1)) : undefined

  const inRepertoire = new Set(options.map((e) => e.san))
  const engine = useEngine(fen, engineOn)
  const gameOver = played.length > 0 && !engine.lines.length && isGameOver(fen)

  const arrows: Arrow[] = options.flatMap((e) => {
    const p = playMove(fen, e.san)
    return p ? [{ startSquare: p.from, endSquare: p.to, color: mine ? MY_ARROW : THEIR_ARROW }] : []
  })
  const bestUci = engineOn ? engine.lines[0]?.pv[0] : undefined
  if (bestUci) {
    const [from, to] = [bestUci.slice(0, 2), bestUci.slice(2, 4)]
    // If the engine's best move is already a repertoire move, its arrow is already drawn.
    if (!arrows.some((a) => a.startSquare === from && a.endSquare === to)) {
      arrows.push({ startSquare: from, endSquare: to, color: ENGINE_ARROW })
    }
  }

  /** Play a move: adds it to the repertoire (if new) and goes there. */
  const play = (move: string | { from: string; to: string }) => {
    const p = playMove(fen, move)
    if (!p) return false
    void addMove(repId, fen, p.san)
    setPath([...path, p.san])
    return true
  }
  const onMove = (from: string, to: string) => play({ from, to })

  const back = () => setPath((p) => p.slice(0, -1))
  const forward = () => options[0] && setPath([...path, options[0].san])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'ArrowLeft') back()
      else if (e.key === 'ArrowRight') forward()
      else if (e.key === 'Home') setPath([])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const remove = async (edgeIndex: number) => {
    const edge = options[edgeIndex]
    const count = edgesRemovedByDeleting(edges ?? [], edge).length
    if (count > 1 && !confirm(`Delete ${edge.san} and the ${count - 1} moves after it?`)) return
    await deleteMove(repId, edge.id!)
  }

  return (
    <div className="workspace">
      <section className="board-column">
        <Board
          fen={fen}
          orientation={flipped ? (repertoire.color === 'white' ? 'black' : 'white') : repertoire.color}
          onMove={onMove}
          arrows={arrows}
          lastMove={played.at(-1)}
        />
        <div className="board-controls">
          <button onClick={() => setPath([])} disabled={!path.length} title="Start (Home)">⏮</button>
          <button onClick={back} disabled={!path.length} title="Back (←)">◀</button>
          <button onClick={forward} disabled={!options.length} title="Forward (→)">▶</button>
          <button onClick={() => setFlipped((f) => !f)} title="Flip board">⇅</button>
          <button onClick={() => setEngineOn(!engineOn)} className={engineOn ? 'active' : ''} title="Stockfish analysis">
            Engine
          </button>
          <button onClick={() => setExplorerOn(!explorerOn)} className={explorerOn ? 'active' : ''} title="Lichess opening explorer">
            Explorer
          </button>
          <button onClick={() => setImportOpen(!showImport)} className={showImport ? 'active' : ''}>
            Import PGN…
          </button>
        </div>
      </section>

      <section className="side-panel">
        {showImport && <ImportPanel repertoireId={repId} onClose={() => setImportOpen(false)} onImported={() => setImportOpen(true)} />}

        <div className="panel">
          <div className="line">
            {path.length === 0 ? (
              <span className="muted">Starting position</span>
            ) : (
              path.map((san, i) => (
                <button key={i} className="line-move" onClick={() => setPath(path.slice(0, i + 1))}>
                  <span className="num">{moveNumberLabel(i, i === 0)}</span>
                  {san}
                </button>
              ))
            )}
          </div>
          <p className="hint">
            {mine ? 'Your move.' : "Opponent's move."} Play a move on the board to add it to the repertoire.
          </p>
        </div>

        <div className="panel">
          <h3>{mine ? 'Your moves here' : 'Opponent replies you prepare for'}</h3>
          {options.length === 0 ? (
            <p className="muted">None yet: this is the end of the line.</p>
          ) : (
            <ul className="option-list">
              {options.map((e, i) => (
                <li key={e.id}>
                  <button className={`chip ${mine ? 'mine' : 'theirs'}`} onClick={() => setPath([...path, e.san])}>
                    {e.san}
                  </button>
                  {e.comment && <span className="comment-preview">{e.comment}</span>}
                  <button className="icon danger" onClick={() => remove(i)} title={`Delete ${e.san}`}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          {mine && options.length > 1 && (
            <p className="hint">
              You have {options.length} moves here. In drills any of them counts as correct.
            </p>
          )}
        </div>

        {currentEdge && (
          <div className="panel">
            <h3>Note on {path.at(-1)}</h3>
            <textarea
              key={currentEdge.id}
              defaultValue={currentEdge.comment ?? ''}
              placeholder="Ideas, plans, traps to remember…"
              onBlur={(e) => setComment(currentEdge.id!, e.target.value)}
              rows={3}
            />
          </div>
        )}

        {engineOn && (
          <EnginePanel
            fen={fen}
            ply={path.length}
            lines={engine.lines}
            error={engine.error}
            inRepertoire={inRepertoire}
            onPlay={(san) => play(san)}
            gameOver={gameOver}
          />
        )}
        {explorerOn && (
          <ExplorerPanel
            fen={fen}
            source={explorerSource}
            onSourceChange={setExplorerSource}
            inRepertoire={inRepertoire}
            onPlay={(san) => play(san)}
          />
        )}

        <div className="panel">
          <h3>Repertoire</h3>
          <MoveTree idx={idx} currentPath={path} onSelect={setPath} />
        </div>
      </section>
    </div>
  )
}
