import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Arrow } from 'react-chessboard'
import { Board } from '../components/Board'
import { MoveTree } from '../components/MoveTree'
import { ImportPanel } from '../components/ImportPanel'
import { EnginePanel } from '../components/EnginePanel'
import { ExplorerPanel } from '../components/ExplorerPanel'
import { ShortcutsPanel } from '../components/ShortcutsPanel'
import { isGameOver, playMove, sideToMove, START_FEN, type PlayedMove } from '../lib/chess'
import { addMove, db, deleteMove, makeMainline, setArrowColor, setComment, setMark, type Repertoire } from '../lib/db'
import {
  ARROW_COLOR_NAMES,
  ARROW_COLORS,
  arrowColorFor,
  autoArrowColor,
  ENGINE_ARROW,
  MARK_NAMES,
  MARKS,
} from '../lib/arrows'
import { edgesRemovedByDeleting, indexEdges, movesFrom, type MoveEdge } from '../lib/tree'
import type { ExplorerSource } from '../lib/explorer'
import { useEngine } from '../lib/useEngine'
import { useStoredState } from '../lib/useStoredState'

export function Builder({ repertoire, nav }: { repertoire: Repertoire; nav: ReactNode }) {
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
  const [optionsOpen, setOptionsOpen] = useStoredState('panel-options', true)
  const [moveOpen, setMoveOpen] = useStoredState('panel-move', true)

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
  const prevOptions = played.length ? movesFrom(idx, prevFen) : []
  const currentEdge = prevOptions.find((e) => e.san === path.at(-1))
  const currentIsMainline = !!currentEdge && prevOptions[0] === currentEdge

  const inRepertoire = new Set(options.map((e) => e.san))
  const engine = useEngine(fen, engineOn)
  const gameOver = played.length > 0 && !engine.lines.length && isGameOver(fen)

  // The first move stored at a position is its main line; the rest are side lines.
  const arrows: Arrow[] = options.flatMap((e, i) => {
    const p = playMove(fen, e.san)
    return p ? [{ startSquare: p.from, endSquare: p.to, color: arrowColorFor(e, i === 0) }] : []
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

  /** Delete a move and every move after it. Returns false if the user cancelled. */
  const removeEdge = async (edge: MoveEdge) => {
    const count = edgesRemovedByDeleting(edges ?? [], edge).length
    if (count > 1 && !confirm(`Delete ${edge.san} and the ${count - 1} moves after it?`)) return false
    await deleteMove(repId, edge.id!)
    return true
  }
  const remove = (edgeIndex: number) => removeEdge(options[edgeIndex])
  /** Delete the move just played on the board, then step back to before it. */
  const removeCurrent = async () => {
    if (currentEdge && (await removeEdge(currentEdge))) setPath((p) => p.slice(0, -1))
  }

  return (
    <div className="workspace with-menu builder">
      <aside className="menu-column">
        {nav}
        <div className="panel-tabs">
          <button onClick={() => setOptionsOpen(!optionsOpen)} className={optionsOpen ? 'active' : ''} title="Moves stored from this position">
            Next moves
          </button>
          <button onClick={() => setMoveOpen(!moveOpen)} className={moveOpen ? 'active' : ''} title="Mark, arrow color and note for the last move">
            This move
          </button>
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
        <ShortcutsPanel repertoireId={repId} currentPath={path} onGo={setPath} />
      </aside>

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
        </div>
      </section>

      <section className="side-panel">
        {showImport && <ImportPanel repertoireId={repId} onClose={() => setImportOpen(false)} onImported={() => setImportOpen(true)} />}

        <div className="panel">
          <h3>Repertoire</h3>
          <MoveTree idx={idx} currentPath={path} onSelect={setPath} />
          {currentEdge && (
            <button className="delete-move" onClick={removeCurrent} title="Delete this move and every move after it">
              Delete {path.at(-1)}
            </button>
          )}
        </div>

        {optionsOpen && (
          <div className="panel">
            <h3>{mine ? 'Your moves here' : 'Opponent replies you prepare for'}</h3>
            {options.length === 0 ? (
              <p className="muted">None yet: this is the end of the line.</p>
            ) : (
              <ul className="option-list">
                {options.map((e, i) => (
                  <li key={e.id}>
                    <button
                      className="chip"
                      style={{ borderLeftColor: arrowColorFor(e, i === 0) }}
                      onClick={() => setPath([...path, e.san])}
                    >
                      {e.san}
                      {e.mark}
                    </button>
                    {e.comment && <span className="comment-preview">{e.comment}</span>}
                    {i > 0 && (
                      <button className="icon" onClick={() => makeMainline(e.id!)} title={`Make ${e.san} the main line`}>
                        ★
                      </button>
                    )}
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
        )}

        {moveOpen && currentEdge && (
          <div className="panel">
            <h3>
              <span className="move-name">{path.at(-1)}{currentEdge.mark}</span> · {currentIsMainline ? 'main line' : 'side line'}
            </h3>
            {!currentIsMainline && (
              <button className="make-main" onClick={() => makeMainline(currentEdge.id!)}>
                Make this the main line
              </button>
            )}
            <div className="move-settings">
              <span className="setting-label">Mark</span>
              <div className="segmented">
                <button className={!currentEdge.mark ? 'active' : ''} onClick={() => setMark(currentEdge.id!, undefined)}>
                  None
                </button>
                {MARKS.map((m) => (
                  <button
                    key={m}
                    className={currentEdge.mark === m ? 'active' : ''}
                    onClick={() => setMark(currentEdge.id!, m)}
                    title={MARK_NAMES[m]}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <span className="setting-label">Arrow</span>
              <div className="color-dots">
                <button
                  className={`color-dot auto${!currentEdge.arrowColor ? ' active' : ''}`}
                  style={{ background: ARROW_COLORS[autoArrowColor(currentEdge, currentIsMainline)] }}
                  onClick={() => setArrowColor(currentEdge.id!, undefined)}
                  title="Automatic: green main line, blue side line, yellow inaccuracy, red mistake/blunder"
                >
                  Auto
                </button>
                {ARROW_COLOR_NAMES.map((c) => (
                  <button
                    key={c}
                    className={`color-dot${currentEdge.arrowColor === c ? ' active' : ''}`}
                    style={{ background: ARROW_COLORS[c] }}
                    onClick={() => setArrowColor(currentEdge.id!, c)}
                    title={c[0].toUpperCase() + c.slice(1)}
                    aria-label={c}
                  />
                ))}
              </div>
            </div>
            <label className="setting-label" htmlFor={`note-${currentEdge.id}`}>Note</label>
            <textarea
              id={`note-${currentEdge.id}`}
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
      </section>
    </div>
  )
}
