import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Arrow } from 'react-chessboard'
import { Board } from '../components/Board'
import { ImportPanel } from '../components/ImportPanel'
import { EnginePanel } from '../components/EnginePanel'
import { ExplorerPanel } from '../components/ExplorerPanel'
import { ShortcutsPanel } from '../components/ShortcutsPanel'
import { Dialog } from '../components/Dialog'
import { Icon } from '../components/Icon'
import { Popover } from '../components/Popover'
import { isGameOver, playMove, sideToMove, START_FEN, type PlayedMove } from '../lib/chess'
import { addMove, db, deleteMove, makeMainline, restoreMoves, setArrowColor, setComment, setMark, folderAncestors, folderAt, type Repertoire } from '../lib/db'
import { ARROW_COLOR_NAMES, ARROW_COLORS, arrowColorFor, autoArrowColor, ENGINE_ARROW, MARK_NAMES, MARKS } from '../lib/arrows'
import { indexEdges, movesFrom, type MoveEdge } from '../lib/tree'
import type { ExplorerSource } from '../lib/explorer'
import { whiteShare } from '../lib/engine'
import { useEngine } from '../lib/useEngine'
import { useExplorer } from '../lib/useExplorer'
import { useStoredState } from '../lib/useStoredState'
import { useCommands } from '../lib/bus'
import { href, savedPath, savePath } from '../lib/nav'
import { writeLocal } from '../lib/local'
import { showToast } from '../lib/toast'

type Lens = 'explorer' | 'engine' | 'positions' | null

const LENS_LABELS: { lens: Exclude<Lens, null>; label: string; key: string }[] = [
  { lens: 'positions', label: 'Positions', key: 'P' },
  { lens: 'explorer', label: 'Explorer', key: 'X' },
  { lens: 'engine', label: 'Engine', key: 'E' },
]

/** Play a list of SAN moves from the start; stops at the first illegal one. */
function playPath(path: string[]): PlayedMove[] {
  const out: PlayedMove[] = []
  let fen = START_FEN
  for (const san of path) {
    const p = playMove(fen, san)
    if (!p) break
    out.push(p)
    fen = p.fen
  }
  return out
}

/** "3.e5" or "3…Bf5": a move with its number. */
function moveName(ply: number, san: string) {
  return `${Math.floor(ply / 2) + 1}${ply % 2 ? '…' : '.'}${san}`
}

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null
  return !!t && (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t.isContentEditable)
}

export function Builder({ repertoire }: { repertoire: Repertoire }) {
  const repId = repertoire.id!
  const edges = useLiveQuery(() => db.moves.where('repertoireId').equals(repId).toArray(), [repId])
  const folders = useLiveQuery(() => db.folders.where('repertoireId').equals(repId).sortBy('order'), [repId])
  const idx = useMemo(() => indexEdges(edges ?? []), [edges])
  // Reopen on the position you were last looking at.
  const [path, setPathState] = useState<string[]>(() => {
    const p = savedPath(repId)
    return playPath(p).length === p.length ? p : []
  })
  const setPath = (p: string[]) => {
    setMoveMenu(false)
    setPathState(p)
    savePath(repId, p)
  }
  const [flipped, setFlipped] = useState(false)
  const [lens, setLens] = useStoredState<Lens>('lens', null)
  const [explorerSource, setExplorerSource] = useStoredState<ExplorerSource>('explorer-source', 'masters')
  const [explorerRetry, setExplorerRetry] = useState(0)
  const [addingFolder, setAddingFolder] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [moveMenu, setMoveMenu] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)

  const played = useMemo(() => playPath(path), [path])
  const fen = played.at(-1)?.fen ?? START_FEN
  const prevFen = played.at(-2)?.fen ?? START_FEN
  const mine = sideToMove(fen) === repertoire.color
  const options = movesFrom(idx, fen)
  const prevOptions = played.length ? movesFrom(idx, prevFen) : []
  const currentEdge = prevOptions.find((e) => e.san === path.at(-1))
  const currentIsMainline = !!currentEdge && prevOptions[0] === currentEdge
  const inRepertoire = new Set(options.map((e) => e.san))

  const engine = useEngine(fen, lens === 'engine')
  const explorer = useExplorer(explorerSource, fen, lens === 'explorer', explorerRetry)
  const gameOver = played.length > 0 && !engine.lines.length && isGameOver(fen)

  // Title: the saved position you are in, else the repertoire.
  const inShortcut = useMemo(() => {
    // Folders with a home position count too; the eyebrow is the folder it sits in.
    let best: { folder: string | null; name: string; length: number } | null = null
    const consider = (p: string[], name: string, folder: string | null) => {
      const prefix = p.length <= path.length && p.every((m, i) => m === path[i])
      if (prefix && (!best || p.length > best.length)) best = { folder, name, length: p.length }
    }
    for (const f of folders ?? []) {
      if (f.path?.length) consider(f.path, f.name, folderAncestors(folders!, f.id!).map((a) => a.name).join(' · ') || null)
      for (const s of f.shortcuts) consider(s.path, s.name, f.name)
    }
    return best as { folder: string | null; name: string; length: number } | null
  }, [folders, path])
  // With no opening or saved position to name, the title is the repertoire and its colour: "1. e4 for White".
  const colorName = repertoire.color === 'white' ? 'White' : 'Black'
  const repTitle = /\b(white|black)\b/i.test(repertoire.name) ? repertoire.name : `${repertoire.name} for ${colorName}`
  const eyebrow = inShortcut?.folder ?? null
  const title = inShortcut?.name ?? repTitle

  // Arrows: the first move stored at a position is its main line; the rest are side lines.
  const arrows: Arrow[] = options.flatMap((e, i) => {
    const p = playMove(fen, e.san)
    return p ? [{ startSquare: p.from, endSquare: p.to, color: arrowColorFor(e, i === 0) }] : []
  })
  const best = lens === 'engine' ? engine.lines[0] : undefined
  const bestUci = best?.pv[0]
  if (bestUci) {
    const [from, to] = [bestUci.slice(0, 2), bestUci.slice(2, 4)]
    if (!arrows.some((a) => a.startSquare === from && a.endSquare === to)) arrows.push({ startSquare: from, endSquare: to, color: ENGINE_ARROW })
  }

  /** Play a move: adds it to the repertoire (if new) and goes there. */
  const play = (move: string | { from: string; to: string }) => {
    const p = playMove(fen, move)
    if (!p) return false
    void addMove(repId, fen, p.san)
    setPath([...path, p.san])
    return true
  }

  const back = () => setPath(path.slice(0, -1))
  const forward = () => options[0] && setPath([...path, options[0].san])
  const toggleLens = (l: Exclude<Lens, null>) => setLens(lens === l ? null : l)

  /** Delete a move and every move after it, with Undo in a message. */
  const removeEdge = async (edge: MoveEdge, ply: number) => {
    const removed = await deleteMove(repId, edge.id!)
    const after = removed.edges.length - 1
    showToast(`Deleted ${moveName(ply, edge.san)}${after ? ` and ${after} move${after === 1 ? '' : 's'} after it` : ''}`, {
      label: 'Undo',
      run: () => void restoreMoves(removed),
    })
  }
  const removeCurrent = async () => {
    if (!currentEdge) return
    const ply = path.length - 1
    setPath(path.slice(0, -1))
    setMoveMenu(false)
    await removeEdge(currentEdge, ply)
  }
  const drillHere = () => {
    writeLocal(`focus-${repId}`, path.length ? { path } : null)
    location.hash = href('train', repId)
  }

  useCommands((c) => {
    if (c.type === 'lens') toggleLens(c.lens)
    else if (c.type === 'flip') setFlipped((f) => !f)
    else if (c.type === 'import') setImportOpen(true)
    else if (c.type === 'drill-here') drillHere()
    else if (c.type === 'goto' && c.repertoireId === repId) setPath(c.path)
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return
      const k = e.key
      if (k === 'ArrowLeft') back()
      else if (k === 'ArrowRight') forward()
      else if (k === 'Home') setPath([])
      else if (k === 'End') {
        // Follow the main line to its end.
        const p = [...path]
        let f = fen
        for (let i = 0; i < 300; i++) {
          const next = movesFrom(idx, f)[0]
          const pm = next && playMove(f, next.san)
          if (!pm) break
          p.push(next.san)
          f = pm.fen
        }
        setPath(p)
      } else if (k === 'f' || k === 'F') setFlipped((x) => !x)
      else if (k === 'x' || k === 'X') toggleLens('explorer')
      else if (k === 'e' || k === 'E') toggleLens('engine')
      else if (k === 'p' || k === 'P') toggleLens('positions')
      else if (k === 'd' || k === 'D') drillHere()
      else if ((k === 'n' || k === 'N') && currentEdge) {
        setMoveMenu(true)
        setTimeout(() => document.getElementById('move-note')?.focus())
      }
      else if (k === 'Delete' && currentEdge) void removeCurrent()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const evalShare = best ? whiteShare(best) : null
  const orientation = flipped ? (repertoire.color === 'white' ? 'black' : 'white') : repertoire.color
  const empty = edges?.length === 0

  return (
    <div className="build">
      <section className="board-area">
        <div className="board-row">
          <div className={`eval-line${evalShare == null ? ' off' : ''}${orientation === 'black' ? ' flipped' : ''}`} aria-hidden="true">
            <i style={{ height: `${(evalShare ?? 0.5) * 100}%` }} />
          </div>
          <Board fen={fen} orientation={orientation} onMove={(from, to) => play({ from, to })} arrows={arrows} lastMove={played.at(-1)} />
        </div>
        <div className="under-board">
          <span className="muted small">{lens === 'engine' && best ? `${best.cp != null ? (best.cp > 0 ? '+' : '') + (best.cp / 100).toFixed(1) : `#${best.mate}`} · depth ${best.depth}` : ''}</span>
          <span className="board-buttons">
            <button className="icon-btn" onClick={() => setPath([])} disabled={!path.length} title="Start (Home)" aria-label="Start"><Icon name="start" /></button>
            <button className="icon-btn" onClick={back} disabled={!path.length} title="Back (←)" aria-label="Back"><Icon name="back" /></button>
            <button className="icon-btn" onClick={forward} disabled={!options.length} title="Forward (→)" aria-label="Forward"><Icon name="forward" /></button>
            <button className="icon-btn" onClick={() => setFlipped((f) => !f)} title="Flip board (F)" aria-label="Flip board"><Icon name="flip" /></button>
            <button className="icon-btn" onClick={drillHere} disabled={!options.length && !path.length} title="Train from this position (D)" aria-label="Train from this position"><Icon name="play" /></button>
          </span>
        </div>
      </section>

      <section className="column" aria-label="Line and moves">
        <header className="col-head">
          {eyebrow && <div className="eyebrow">{eyebrow}</div>}
          <h1 className="title">{title}</h1>
        </header>

        <div className="lens">
          <div className="lens-tabs" role="tablist" aria-label="Tools">
            {LENS_LABELS.map((l) => (
              <button key={l.lens} role="tab" aria-selected={lens === l.lens} className={lens === l.lens ? 'on' : ''} onClick={() => toggleLens(l.lens)} title={`${l.label} (${l.key})`}>
                {l.label}
              </button>
            ))}
            {lens === 'positions' && !folderAt(folders ?? [], path) && (
              <button className="lens-action" onClick={() => setAddingFolder(true)} title="Make a folder for saved positions">+ Folder</button>
            )}
          </div>
          {lens === 'explorer' && (
            <ExplorerPanel
              source={explorerSource}
              onSourceChange={setExplorerSource}
              state={explorer}
              onRetry={() => setExplorerRetry((r) => r + 1)}
              inRepertoire={inRepertoire}
              opponentToMove={!mine}
              onPlay={(san) => play(san)}
            />
          )}
          {lens === 'engine' && (
            <EnginePanel fen={fen} ply={path.length} lines={engine.lines} error={engine.error} inRepertoire={inRepertoire} onPlay={(san) => play(san)} gameOver={gameOver} />
          )}
          {lens === 'positions' && (
            <ShortcutsPanel repertoireId={repId} currentPath={path} onGo={setPath} addingFolder={addingFolder} onAddingFolderChange={setAddingFolder} />
          )}
        </div>

        {empty ? (
          <div className="col-empty">
            <p>Play the first move on the board to start this repertoire.</p>
            <p className="muted">
              Or <button className="link" onClick={() => setImportOpen(true)}>import a PGN</button>, for example a Lichess study.
            </p>
          </div>
        ) : (
          <>
            <div className="line" aria-label="Current line">
              {path.length === 0 && <p className="muted line-start">Starting position</p>}
              {Array.from({ length: Math.ceil(path.length / 2) }, (_, row) => (
                <div className="line-row" key={row}>
                  <span className="num">{row + 1}.</span>
                  {[row * 2, row * 2 + 1].map((i) => {
                    if (i >= path.length) return <span key={i} />
                    const edge = movesFrom(idx, played[i - 1]?.fen ?? START_FEN).find((e) => e.san === path[i])
                    const isCurrent = i === path.length - 1
                    return (
                      <span key={i} className="line-cell">
                        <button className={`line-move${isCurrent ? ' current' : ''}`} onClick={() => setPath(path.slice(0, i + 1))}>
                          {path[i]}
                          {edge?.mark}
                          {edge?.comment && !isCurrent && <span className="has-note">•</span>}
                        </button>
                        {isCurrent && currentEdge && (
                          <button
                            ref={menuButton}
                            className={`icon-btn move-more${moveMenu ? ' on' : ''}`}
                            onClick={() => setMoveMenu((m) => !m)}
                            aria-expanded={moveMenu}
                            aria-label={`Note and options for ${moveName(i, path[i])}`}
                            title="Note, mark, arrow colour, main line, delete (N)"
                          >
                            <Icon name="more" size={18} />
                          </button>
                        )}
                      </span>
                    )
                  })}
                </div>
              ))}
            </div>
          </>
        )}

        {!empty && (
          <>
            {options.length > 0 && (
              <div className="options">
                <span className="muted">Next:</span>
                {options.map((e, i) => (
                  <button key={e.id} className="option" onClick={() => setPath([...path, e.san])} title={e.comment}>
                    <i className="dot" style={{ background: arrowColorFor(e, i === 0) }} />
                    {moveName(path.length, e.san)}
                    {e.mark}
                    {e.comment && <span className="has-note">•</span>}
                  </button>
                ))}
              </div>
            )}

            {currentEdge?.comment && !moveMenu && (
              <button className="note-preview" onClick={() => setMoveMenu(true)} title="Edit note (N)">
                {currentEdge.comment}
              </button>
            )}

            {moveMenu && currentEdge && (
              <Popover anchor={menuButton} onClose={() => setMoveMenu(false)} label={`Move ${moveName(path.length - 1, currentEdge.san)}`} className="move-pop">
                <div className="pop-label">
                  {moveName(path.length - 1, currentEdge.san)}
                  {currentEdge.mark}
                  {currentIsMainline ? ' · main line' : ' · side line'}
                </div>
                <NoteEditor key={currentEdge.id} edge={currentEdge} />
                <div className="move-menu">
                  <div className="mini-seg" role="group" aria-label="Mark">
                    <button className={!currentEdge.mark ? 'on' : ''} onClick={() => setMark(currentEdge.id!, undefined)}>No mark</button>
                    {MARKS.map((m) => (
                      <button key={m} className={currentEdge.mark === m ? 'on' : ''} onClick={() => setMark(currentEdge.id!, m)} title={MARK_NAMES[m]}>
                        {m}
                      </button>
                    ))}
                  </div>
                  <div className="swatches" role="group" aria-label="Arrow colour">
                    <button
                      className={`swatch auto${!currentEdge.arrowColor ? ' on' : ''}`}
                      style={{ background: ARROW_COLORS[autoArrowColor(currentEdge, currentIsMainline)] }}
                      onClick={() => setArrowColor(currentEdge.id!, undefined)}
                      title="Automatic: green main line, blue side line, yellow and red for marked moves"
                    >
                      Auto
                    </button>
                    {ARROW_COLOR_NAMES.map((c) => (
                      <button
                        key={c}
                        className={`swatch${currentEdge.arrowColor === c ? ' on' : ''}`}
                        style={{ background: ARROW_COLORS[c] }}
                        onClick={() => setArrowColor(currentEdge.id!, c)}
                        aria-label={`${c} arrow`}
                        title={c[0].toUpperCase() + c.slice(1)}
                      />
                    ))}
                  </div>
                  <div className="menu-links">
                    {!currentIsMainline && <button className="link" onClick={() => makeMainline(currentEdge.id!)}>Make main line</button>}
                    <button className="link danger" onClick={() => void removeCurrent()}>Delete this move and what follows</button>
                  </div>
                </div>
              </Popover>
            )}
          </>
        )}

      </section>

      {importOpen && (
        <Dialog title={`Import PGN into ${repertoire.name}`} onClose={() => setImportOpen(false)} wide>
          <ImportPanel repertoireId={repId} />
        </Dialog>
      )}
    </div>
  )
}

/** The note on a move: saves itself while you type. */
function NoteEditor({ edge }: { edge: MoveEdge }) {
  const [text, setText] = useState(edge.comment ?? '')
  const [state, setState] = useState<'idle' | 'typing' | 'saved'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latest = useRef(text)
  const save = () => {
    clearTimeout(timer.current)
    if ((edge.comment ?? '') !== latest.current.trim()) {
      void setComment(edge.id!, latest.current)
      setState('saved')
    }
  }
  // Save on leaving the move or the page, too.
  useEffect(() => () => save(), []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onHide = () => save()
    window.addEventListener('pagehide', onHide)
    return () => window.removeEventListener('pagehide', onHide)
  })
  return (
    <div className="note-wrap">
      <textarea
        id="move-note"
        className="note"
        value={text}
        placeholder="Add a note: ideas, plans, traps…"
        rows={Math.min(8, Math.max(2, Math.ceil(text.length / 42) + text.split('\n').length - 1))}
        onChange={(e) => {
          setText(e.target.value)
          latest.current = e.target.value
          setState('typing')
          clearTimeout(timer.current)
          timer.current = setTimeout(save, 600)
        }}
        onBlur={save}
        onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()}
      />
      {state === 'saved' && <span className="saved">Saved</span>}
    </div>
  )
}
