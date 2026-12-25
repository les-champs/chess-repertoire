import { useEffect, useMemo, useRef, useState } from 'react'
import type { Arrow } from 'react-chessboard'
import { Board } from '../components/Board'
import { Dialog } from '../components/Dialog'
import { NameField } from '../components/Fields'
import { Icon } from '../components/Icon'
import { ImportPanel } from '../components/ImportPanel'
import { MovesTable, TokenSetup } from '../components/MovesTable'
import { Openings } from '../components/Openings'
import { Sheet, TrainSheet } from '../components/Sheet'
import { Popover } from '../components/Popover'
import { ARROW_COLOR_NAMES, ARROW_COLORS, arrowColorFor, MARK_NAMES, MARKS, type ArrowColor, type MoveMark } from '../lib/arrows'
import { isGameOver, playMove, sideToMove, START_FEN } from '../lib/chess'
import { changeMoves, db, deleteMove, folderAt, keepMoves, makeMainline, nameLine, renameFolder, renameRepertoire, restoreMoves, setArrowColor, setFolderPath, setMark, undoKept } from '../lib/db'
import { shortScore } from '../lib/engine'
import type { ExplorerSource } from '../lib/explorer'
import type { Focus } from '../lib/focus'
import { isCovered, isTyping } from '../lib/keys'
import { fenBefore, homeOf, looseShortcuts, moveName, playPath, runName, samePath, savedAlong, startsWith, type Cell } from '../lib/lines'
import { readLocal, writeLocal } from '../lib/local'
import { href, savedOpening, savedPath, saveOpening, savePath, type Page } from '../lib/nav'
import { useCommands } from '../lib/bus'
import { moveRows } from '../lib/table'
import { showToast } from '../lib/toast'
import { movesFrom, type MoveEdge } from '../lib/tree'
import { pushUndo, undoLast } from '../lib/undo'
import { useEngine } from '../lib/useEngine'
import { useExplorer } from '../lib/useExplorer'
import type { Shelf } from '../lib/useLibrary'
import { useSheet } from '../lib/useSheet'
import { useStoredState } from '../lib/useStoredState'
import { useTrainer } from '../lib/useTrainer'

/** Where you are: a repertoire, an opening in it (null: all of it), and the moves on the board. */
interface Place {
  rep: number
  /** Undefined: whichever opening the moves belong to. */
  open: number | null | undefined
  here: string[]
}

const TABLE_ROWS = 8

function readPlace(rep: number): Place {
  const path = savedPath(rep)
  return { rep, open: savedOpening(rep), here: playPath(path).length === path.length ? path : [] }
}

/**
 * The one page. Left: your openings. Middle: the board. Right: the lines of the
 * open opening, the moves you could play, and the orange key that keeps them.
 *
 * Moves are tried first: whatever is on the board that isn't in the repertoire is
 * "in hand", drawn dashed in the sheet, until the orange key (or ↵) puts it in.
 */
export function Workspace({ library, shelf, page }: { library: Shelf[]; shelf: Shelf; page: Page }) {
  const { repertoire, idx, folders } = shelf
  const repId = repertoire.id!
  const training = page === 'train'

  const [stored, setPlace] = useState<Place>(() => readPlace(repId))
  const place = stored.rep === repId ? stored : readPlace(repId)
  if (place !== stored) setPlace(place)
  const { here } = place
  const opening = (place.open === undefined ? folderAt(folders, here) : folders.find((f) => f.id === place.open)) ?? null
  const home = opening ? homeOf(opening, folders) : []
  const title = opening ? opening.name : repertoire.name
  const titleKey = opening ? `f${opening.id}` : `r${repId}`

  const [flipped, setFlipped] = useState(false)
  const [source, setSource] = useStoredState<ExplorerSource>('explorer-source', 'masters')
  const [engineOn, setEngineOn] = useStoredState('engine-on', true)
  const [retry, setRetry] = useState(0)
  const [importing, setImporting] = useState(false)
  const [palette, setPalette] = useState(false)
  const arrowKey = useRef<HTMLButtonElement>(null)
  // Which name is being typed: a line's (by its first move), or the title of something just made.
  const [naming, setNaming] = useState<number | null>(null)
  const [titleFor, setTitleFor] = useState<string | null>(null)
  const [noting, setNoting] = useState(false)

  const visit = (next: Place) => {
    setPlace(next)
    setPalette(false)
    setNaming(null)
    setNoting(false)
    savePath(next.rep, next.here)
    saveOpening(next.rep, next.open)
  }
  /** Go to a position. The opening stays open unless the moves leave it. */
  const go = (path: string[]) => {
    const fits = !opening || !home || startsWith(path, home) || startsWith(home, path)
    visit({ rep: repId, here: path, open: fits ? (opening?.id ?? null) : (folderAt(folders, path)?.id ?? null) })
  }
  const openPlace = (rep: number, open: number | null, path?: string[]) => {
    const next = { rep, open, here: path ?? savedPath(rep) }
    visit(next)
    location.hash = href(page, rep)
  }

  // ── What is on the board: moves you have, then moves being tried ──
  const played = useMemo(() => playPath(here), [here])
  const fen = played.at(-1)?.fen ?? START_FEN
  const saved = useMemo(() => savedAlong(idx, played), [idx, played])
  const tried = here.slice(saved.length)
  const current = !tried.length ? (saved.at(-1) ?? null) : null
  const blank = !!opening && !home
  const prepared = movesFrom(idx, fen)
  const splitFen = fenBefore(played, saved.length)
  // Your own move at the point where the tried ones begin: the one Replace swaps out.
  const old = tried.length && sideToMove(splitFen) === repertoire.color ? movesFrom(idx, splitFen)[0] : undefined

  // ── The sheet ──
  const sheet = useSheet({ repertoireId: repId, idx, folders, openId: opening?.id, home: home?.join(' '), played, saved: saved.length, naming })
  const cursor = tried.length ? sheet.last : current

  // ── Putting moves in, changing and taking them out; everything can be undone ──
  const keep = async (replace = false) => {
    if (blank ? !here.length : !tried.length) return
    if (replace && !old) return
    const kept = await keepMoves(repId, splitFen, tried, replace)
    if (blank) await setFolderPath(opening.id!, here)
    const undo = pushUndo(async () => {
      await undoKept(kept)
      if (blank) await db.folders.put(opening)
    })
    if (replace) {
      const after = kept.removed.edges.length - 1
      showToast(`${moveName(saved.length, old!.san)}${after > 0 ? ` and ${after} after it` : ''} replaced.`, { label: 'Undo', run: () => void undo() })
    }
  }
  const remove = async () => {
    if (!current) return
    const path = here
    go(here.slice(0, -1))
    const removed = await deleteMove(repId, current.id!)
    const after = removed.edges.length - 1
    const undo = pushUndo(async () => {
      await restoreMoves(removed)
      go(path)
    })
    showToast(`${moveName(path.length - 1, current.san)}${after > 0 ? ` and ${after} after it` : ''} deleted.`, { label: 'Undo', run: () => void undo() })
  }
  const change = async (ids: number[], run: () => Promise<unknown>) => {
    pushUndo(await changeMoves(ids, run))
  }
  const mark = (m: MoveMark | undefined) => current && change([current.id!], () => setMark(current.id!, m))
  const paint = (c: ArrowColor | undefined) => current && change([current.id!], () => setArrowColor(current.id!, c))
  const siblings = current ? movesFrom(idx, current.fromFen) : []
  const isMain = !!current && siblings[0]?.id === current.id
  const makeMain = () => current && !isMain && change(siblings.map((e) => e.id!), () => makeMainline(current.id!))
  const nameIt = async (cell: Cell, name: string) => {
    const at = folders.find((f) => f.id !== opening?.id && f.path && samePath(f.path, cell.path))
    const before = await db.folders.where('repertoireId').equals(repId).toArray()
    // A line that is an opening of its own has one name in both places.
    if (at && !cell.edge.name) {
      if (name) await renameFolder(at.id!, name)
      pushUndo(() => db.folders.bulkPut(before))
      return
    }
    const undoMove = await changeMoves([cell.edge.id!], () => nameLine(repId, cell.edge.id!, cell.path, name))
    pushUndo(async () => {
      await undoMove()
      await db.folders.bulkPut(before)
    })
  }

  /** Type a name for the line that starts with this move. How the opening itself starts goes by its title. */
  const startNaming = () => {
    if (!current) return
    if (sheet.way.some((c) => c.edge.id === current.id)) setTitleFor(titleKey)
    else setNaming(current.id!)
  }

  // ── Training ──
  const focus: Focus = readLocal<Focus>(`focus-${repId}`, null)
  const trainer = useTrainer(shelf, focus, training ? `${repId} ${JSON.stringify(focus)}` : null)
  const train = (from: Focus) => {
    writeLocal(`focus-${repId}`, from)
    location.hash = href('train', repId)
  }
  const trainOpening = () => !blank && train(opening ? { folderId: opening.id! } : null)
  const trainHere = () => train(saved.length ? { path: saved.map((e) => e.san) } : null)
  const stop = () => (location.hash = href('build', repId))

  // ── The moves you could play ──
  const engine = useEngine(fen, engineOn && !training)
  const explorer = useExplorer(source, fen, !training, retry)
  const games = explorer.status === 'ok' ? explorer.data : explorer.status === 'loading' ? explorer.previous : undefined
  const stale = explorer.status === 'loading'
  const rows = useMemo(
    // While the games of a new position load, the old ones stay (dimmed) so the table doesn't jump.
    () => moveRows({ games, prepared: stale && games ? [] : prepared, engine: stale && games ? [] : engine.lines, fen, opponentToMove: sideToMove(fen) !== repertoire.color, max: TABLE_ROWS }),
    [games, stale, prepared, engine.lines, fen, repertoire.color],
  )
  const over = played.length > 0 && isGameOver(fen)
  const best = engineOn ? engine.lines[0] : undefined

  const play = (move: string | { from: string; to: string }) => {
    const p = playMove(fen, move)
    if (p) go([...here, p.san])
    return !!p
  }
  const arrows: Arrow[] = prepared.flatMap((e, i) => {
    const p = playMove(fen, e.san)
    return p ? [{ startSquare: p.from, endSquare: p.to, color: arrowColorFor(e, i === 0) }] : []
  })

  const toggleEngine = () => setEngineOn(!engineOn)
  const switchGames = () => setSource(source === 'masters' ? 'lichess' : 'masters')
  useCommands((c) => {
    if (c.type === 'engine') toggleEngine()
    else if (c.type === 'games') switchGames()
    else if (c.type === 'flip') setFlipped((f) => !f)
    else if (c.type === 'import') setImporting(true)
    else if (c.type === 'drill-here') trainHere()
    else if (c.type === 'goto' && c.repertoireId === repId) visit({ rep: repId, here: c.path, open: c.opening })
  })

  /** To the line above or below, at its first move. */
  const toLine = (by: 1 | -1) => {
    const { lines } = sheet
    const at = lines.findIndex((l) => l.cells.some((c) => c.edge.id === cursor?.id))
    const next = at < 0 ? (by > 0 ? lines[0] : undefined) : lines[at + by]
    if (next) go(next.cells[0].path)
    else if (by < 0 && at === 0 && home) go(home)
  }
  const toEnd = () => {
    const path = saved.map((e) => e.san)
    const seen = new Set<MoveEdge>()
    for (let e = movesFrom(idx, splitFen)[0]; e && !seen.has(e); e = (idx.get(e.toFen) ?? [])[0]) {
      seen.add(e)
      path.push(e.san)
    }
    go(path)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || isCovered()) return
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
      if ((e.metaKey || e.ctrlKey) && k === 'z' && !e.shiftKey && !training) {
        e.preventDefault()
        void undoLast()
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      // A key reached with Tab does its own thing on Enter and Space.
      if ((k === 'Enter' || k === ' ') && e.target instanceof HTMLButtonElement) return
      if (k === 'f') setFlipped((x) => !x)
      else if (training) {
        if ((k === 'Enter' || k === ' ') && trainer.next) trainer.next.run()
        else if (k === ' ') trainer.showAnswer()
        else if (k === 'h') trainer.giveHint()
        else if (k === 'Escape' || k === 't') stop()
        else return
      } else if (k === 'Enter') void keep()
      else if (k === 'r') void keep(true)
      else if (k === 'Escape' && tried.length) go(here.slice(0, saved.length))
      else if (k === 'ArrowLeft') go(here.slice(0, -1))
      else if (k === 'ArrowRight') go(prepared[0] ? [...here, prepared[0].san] : here)
      else if (k === 'ArrowDown') toLine(1)
      else if (k === 'ArrowUp') toLine(-1)
      else if (k === 'Home') go(home && !samePath(here, home) ? home : [])
      else if (k === 'End') toEnd()
      else if (k === 'Backspace' || k === 'Delete') {
        if (tried.length) go(here.slice(0, -1))
        else void remove()
      } else if (/^[1-9]$/.test(k)) {
        const row = rows[Number(k) - 1]
        if (row && !stale) play(row.san)
      }
      else if (k === 'e') toggleEngine()
      else if (k === 'g') switchGames()
      else if (k === 't') trainOpening()
      else if (k === 'd') trainHere()
      else if (k === 'n' && current) setNoting(true)
      else if (k === 's' && current) startNaming()
      else if (k === 'l') void makeMain()
      else if (k === 'm') void mark(([undefined, ...MARKS] as const)[(MARKS.indexOf(current?.mark as MoveMark) + 2) % 4])
      else return
      e.preventDefault()
    }
    // A click shouldn't leave the keyboard on the key that was clicked.
    const onClick = (e: MouseEvent) => e.detail > 0 && document.activeElement instanceof HTMLButtonElement && document.activeElement.blur()
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('click', onClick)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('click', onClick)
    }
  })

  useEffect(() => {
    document.title = `${title || 'Untitled'} · Opening Repertoire`
  }, [title])

  // Rows are only redrawn when something in them changed, so what they call must stay the same.
  const latest = useRef({ go, nameIt })
  useEffect(() => {
    latest.current = { go, nameIt }
  })
  const [stable] = useState(() => ({
    go: (path: string[]) => latest.current.go(path),
    name: (cell: Cell, name: string) => void latest.current.nameIt(cell, name),
    named: () => setNaming(null),
  }))

  const orientation = flipped ? (repertoire.color === 'white' ? 'black' : 'white') : repertoire.color
  const due = opening ? (shelf.dueIn.get(opening.id!) ?? 0) : shelf.due
  const inHand = tried.length ? runName(saved.length, tried) : ''
  const flip = (
    <button className="key sq" onClick={() => setFlipped((f) => !f)} aria-label="Flip the board"><Icon name="flip" size={16} /></button>
  )

  return (
    <>
      <Openings
        library={library}
        repertoireId={repId}
        opening={opening?.id ?? null}
        here={here}
        loose={opening ? looseShortcuts(opening.shortcuts, sheet.lines) : []}
        onOpen={(rep, open, path) => {
          if (training) writeLocal(`focus-${rep}`, open == null ? null : { folderId: open })
          openPlace(rep, open, path)
        }}
        onMade={(rep, open, path) => {
          setTitleFor(open == null ? `r${rep}` : `f${open}`)
          openPlace(rep, open, path)
          location.hash = href('build', rep)
        }}
      />

      <section className="mod middle" aria-label="Board">
        <div className="bar">
          <NameField
            key={titleKey}
            className="title"
            value={title}
            placeholder="Untitled"
            label="Name"
            focused={titleFor === titleKey}
            onLeave={() => setTitleFor(null)}
            onSave={(name) => {
              if (opening) {
                void renameFolder(opening.id!, name)
                pushUndo(() => renameFolder(opening.id!, opening.name))
              } else if (name) {
                void renameRepertoire(repId, name)
                pushUndo(() => renameRepertoire(repId, repertoire.name))
              }
            }}
          />
          {engineOn && !training && (
            <span className="lcd readout" aria-label="Engine score" title={best ? `Depth ${best.depth}` : engine.error ?? undefined}>{best ? shortScore(best) : '–'}</span>
          )}
          {flip}
        </div>
        {training ? (
          <Board fen={trainer.fen} orientation={orientation} onMove={trainer.onMove} arrows={trainer.arrows} lastMove={trainer.line.at(-1)} disabled={!trainer.asking} badges={trainer.badges} hints={trainer.hints} glow={trainer.glow} />
        ) : (
          <Board fen={fen} orientation={orientation} onMove={(from, to) => play({ from, to })} arrows={arrows} lastMove={played.at(-1)} />
        )}
        {training ? (
          <div className="bar">
            <button className="key" disabled={!trainer.canHint} onClick={trainer.giveHint}>Hint</button>
            <button className="key" disabled={!trainer.canShow} onClick={trainer.showAnswer}>Show</button>
            <span className="gap" />
            <span className="joined" role="group" aria-label="What to train">
              {(['review', 'practice'] as const).map((m) => (
                <button key={m} className={`key${trainer.mode === m ? ' on' : ''}`} aria-pressed={trainer.mode === m} onClick={() => trainer.setMode(m)}>{m === 'review' ? 'Review' : 'Practice'}</button>
              ))}
            </span>
            <span className="lcd readout">{trainer.counter}</span>
            <button className="key" onClick={stop}>Stop</button>
          </div>
        ) : (
          <div className="bar">
            <span className="lbl">Mark</span>
            <span className="joined" role="group" aria-label="Mark">
              {[undefined, ...MARKS].map((m) => (
                <button key={m ?? 'none'} className={`key${current && current.mark === m ? ' on' : ''}`} disabled={!current} onClick={() => void mark(m)} title={m ? MARK_NAMES[m] : 'No mark'}>{m ?? '–'}</button>
              ))}
            </span>
            <button ref={arrowKey} className={`key${palette ? ' on' : ''}`} disabled={!current} onClick={() => setPalette((p) => !p)} aria-expanded={palette}>
              Arrow{current && <span className="swatch" style={{ background: arrowColorFor(current, isMain) }} />}
            </button>
            <button className="key" disabled={!current} onClick={startNaming}>Name</button>
            {current && !isMain && <button className="key" onClick={() => void makeMain()}>Main line</button>}
            <span className="gap" />
            <button className="key" onClick={trainOpening} disabled={blank}>{due ? `Train ${due}` : 'Train'}</button>
          </div>
        )}
      </section>

      <section className="mod right" aria-label="Lines">
        {training ? (
          <>
            <TrainSheet line={trainer.line} setup={trainer.setupPlies} asking={trainer.asking} />
            <div className="lcd table">
              <div className="say" aria-live="polite">
                <b className={trainer.say.wrong ? 'no' : ''}>{trainer.say.text}</b>
                {trainer.say.more && <span>{trainer.say.more}</span>}
              </div>
            </div>
            <div className="bar tall">
              <button className="key lamp" disabled={!trainer.next} onClick={() => trainer.next?.run()}>{trainer.next?.label ?? 'Next line'}</button>
            </div>
          </>
        ) : (
          <>
            {shelf.edges.length || here.length ? (
              <Sheet way={sheet.way} lines={sheet.lines} current={cursor} naming={naming} noting={noting} onGo={stable.go} onName={stable.name} onNamed={stable.named} />
            ) : (
              <div className="lcd sheet">
                <div className="say">
                  <button className="key" onClick={() => setImporting(true)}>Import a PGN…</button>
                </div>
              </div>
            )}
            <div className="bar">
              <span className="sel">
                <select
                  className="key"
                  aria-label="Games"
                  value={source}
                  onChange={(e) => {
                    setSource(e.target.value as ExplorerSource)
                    e.target.blur()
                  }}
                >
                  <option value="masters">Masters</option>
                  <option value="lichess">Lichess</option>
                </select>
                <Icon name="chevron" size={14} />
              </span>
              <button className={`key${engineOn ? ' on' : ''}`} aria-pressed={engineOn} onClick={toggleEngine}>Engine</button>
              {explorer.status === 'error' && explorer.error.kind !== 'auth' && (
                <>
                  <span className="lbl aside" title={explorer.error.message}>{explorer.error.message}</span>
                  <button className="key" onClick={() => setRetry((r) => r + 1)}>Retry</button>
                </>
              )}
            </div>
            {explorer.status === 'error' && explorer.error.kind === 'auth' ? (
              <TokenSetup error={explorer.error} onSaved={() => setRetry((r) => r + 1)} />
            ) : (
              <MovesTable rows={rows} prepared={prepared} ply={here.length} stale={stale} empty={over ? 'Game over' : explorer.status === 'ok' ? 'No games' : ''} onPlay={play} />
            )}
            <div className="bar tall">
              <button className="key lamp" disabled={blank ? !here.length : !tried.length} onClick={() => void keep()}>
                {blank && here.length ? `Start at ${moveName(here.length - 1, here.at(-1)!)}` : inHand ? `Add ${inHand}` : 'Add'}
              </button>
              <button className="key" disabled={!old || blank} title={old ? `Replace ${moveName(saved.length, old.san)}` : undefined} onClick={() => void keep(true)}>Replace</button>
            </div>
          </>
        )}
      </section>

      {palette && current && (
        <Popover anchor={arrowKey} onClose={() => setPalette(false)} label="Arrow colour" className="pal">
          <button className={`key${current.arrowColor ? '' : ' on'}`} onClick={() => { void paint(undefined); setPalette(false) }}>Auto</button>
          {ARROW_COLOR_NAMES.map((c) => (
            <button key={c} className={`key sq${current.arrowColor === c ? ' on' : ''}`} aria-label={c} onClick={() => { void paint(c); setPalette(false) }}>
              <span className="swatch" style={{ background: ARROW_COLORS[c] }} />
            </button>
          ))}
        </Popover>
      )}
      {importing && (
        <Dialog title={`Import into ${repertoire.name}`} onClose={() => setImporting(false)} wide>
          <ImportPanel repertoireId={repId} />
        </Dialog>
      )}
    </>
  )
}
