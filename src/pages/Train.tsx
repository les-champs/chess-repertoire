import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Arrow } from 'react-chessboard'
import { Board, type Badge } from '../components/Board'
import { Icon } from '../components/Icon'
import { formatLine, moveNumberLabel, normalizeFen, playMove, sideToMove, START_FEN, type PlayedMove } from '../lib/chess'
import { childFolders, db, saveCard, type Folder, type Repertoire } from '../lib/db'
import { expectedMoves, pickOpponentMove } from '../lib/drill'
import { countEligibleAhead, myPositions, pickReviewReply, reviewStatus, type Eligible } from '../lib/review'
import { formatDue, isDue, schedule, type Card, type Outcome } from '../lib/srs'
import { countLeaves, indexEdges, movesFrom } from '../lib/tree'
import { focusPositions, focusStarts, pickStart, playableStarts, resolveFocus, type Focus, type Start } from '../lib/focus'
import { arrowColorFor } from '../lib/arrows'
import { href } from '../lib/nav'
import { useNow } from '../lib/useNow'
import { useStoredState } from '../lib/useStoredState'

/**
 * Train: one page for both ways of drilling.
 * review:   spaced repetition. Lines are steered towards positions that are due,
 *           new moves are taught (arrow shown), and every answer is scheduled.
 * practice: random lines, nothing is recorded.
 */
type Mode = 'review' | 'practice'
type Phase = 'idle' | 'you' | 'opponent' | 'done' | 'finished' | 'empty'
type Feedback =
  | { kind: 'right'; san: string; square: string; atFen: string; comment?: string; alternatives: string[]; note?: string }
  | { kind: 'wrong'; san: string; square: string; atFen: string }
  | null

const MAX_PLIES = 200
const OPPONENT_DELAY_MS = 450
export const NEW_PER_SESSION = 10

const EMPTY_STATS = { lines: 0, perfectLines: 0, moves: 0, firstTry: 0, reviewed: 0, remembered: 0, learned: 0 }

function focusLabel(folders: Folder[], focus: Focus): string | null {
  if (!focus) return null
  if ('path' in focus) return focus.path.length ? `from ${formatLine(focus.path)}` : null
  const folder = folders.find((f) => f.id === focus.folderId)
  if (!folder) return null
  return (focus.shortcutId && folder.shortcuts.find((s) => s.id === focus.shortcutId)?.name) || folder.name
}

/** The picker's folder entries: each folder, then the folders and shortcuts inside it, indented. */
function folderOptions(folders: Folder[], parentId: number | undefined, depth: number): ReactNode[] {
  const pad = '\u2003'.repeat(depth)
  return childFolders(folders, parentId).flatMap((f) => [
    <option key={f.id} value={JSON.stringify({ folderId: f.id })} disabled={!focusStarts(folders, { folderId: f.id! }).length}>
      {pad}{f.name}
    </option>,
    ...folderOptions(folders, f.id, depth + 1),
    ...f.shortcuts.map((s) => (
      <option key={`${f.id}-${s.id}`} value={JSON.stringify({ folderId: f.id, shortcutId: s.id })}>
        {pad}{'\u2003'}{s.name}
      </option>
    )),
  ])
}

export function Train({ repertoire }: { repertoire: Repertoire }) {
  const repId = repertoire.id!
  const color = repertoire.color
  const edges = useLiveQuery(() => db.moves.where('repertoireId').equals(repId).toArray(), [repId])
  const storedCards = useLiveQuery(() => db.cards.where('repertoireId').equals(repId).toArray(), [repId])
  const folders = useLiveQuery(() => db.folders.where('repertoireId').equals(repId).sortBy('order'), [repId])
  const idx = useMemo(() => indexEdges(edges ?? []), [edges])
  const mine = useMemo(() => myPositions(edges ?? [], color), [edges, color])

  // What to train: all lines, a folder, one shortcut, or a position picked on Build.
  const [storedFocus, setStoredFocus] = useStoredState<Focus>(`focus-${repId}`, null)
  const focus = resolveFocus(folders ?? [], storedFocus)
  const startsFor = (f: Focus) => playableStarts(idx, focusStarts(folders ?? [], f))
  const starts = startsFor(focus)
  const scope = focusPositions(idx, starts)
  const focusName = focusLabel(folders ?? [], focus)

  // Cards graded this session, applied right away (the database copy catches up a moment later).
  const [localCards, setLocalCards] = useState<Map<string, Card>>(new Map())
  const [newIntroduced, setNewIntroduced] = useState(0)
  const now = useNow()
  const cards = useMemo(() => {
    const m = new Map<string, Card>((storedCards ?? []).map((c) => [c.fen, c]))
    for (const [fen, c] of localCards) m.set(fen, c)
    return m
  }, [storedCards, localCards])

  const [mode, setMode] = useState<Mode>('review')
  const review = mode === 'review'
  const [fen, setFen] = useState(START_FEN)
  const [line, setLine] = useState<PlayedMove[]>([])
  const [phase, setPhase] = useState<Phase>('idle')
  const [feedback, setFeedback] = useState<Feedback>(null)
  const [missesHere, setMissesHere] = useState(0)
  const [gradedHere, setGradedHere] = useState(false)
  // 0: no help, 1: the piece to move is outlined, 2: the answer is drawn.
  const [hint, setHint] = useState(0)
  const [stats, setStats] = useState(EMPTY_STATS)
  const [graded, setGraded] = useState<Set<string>>(new Set())
  const [sessionTotal, setSessionTotal] = useState(0)
  const [lineMistakes, setLineMistakes] = useState(0)
  // How many moves at the start of the line were played for you, to reach the chosen position.
  const [setupPlies, setSetupPlies] = useState(0)

  /** Is this position worth reviewing now? Due, or new while this session's new-move allowance lasts. */
  const makeEligible =
    (cardMap: Map<string, Card>, newCount: number): Eligible =>
    (f) => {
      if (!mine.has(f) || !scope.has(f)) return false
      const card = cardMap.get(f)
      return card ? isDue(card) : newCount < NEW_PER_SESSION
    }
  const eligible = makeEligible(cards, newIntroduced)

  const phaseFor = (m: Mode, f: string, plies: number, elig: Eligible): Phase => {
    if (plies >= MAX_PLIES || movesFrom(idx, f).length === 0) return 'done'
    if (m === 'review' && countEligibleAhead(idx, f, elig) === 0) return 'done'
    return sideToMove(f) === color ? 'you' : 'opponent'
  }

  const grade = (key: string, outcome: Outcome): Map<string, Card> => {
    const next = schedule(cards.get(key), outcome)
    setLocalCards((m) => new Map(m).set(key, next))
    setGradedHere(true)
    setGraded((g) => new Set(g).add(key))
    void saveCard({ ...next, repertoireId: repId, fen: key })
    const merged = new Map(cards)
    merged.set(key, next)
    return merged
  }

  /** Move to a new position and work out what happens next. */
  const advance = (p: PlayedMove, plies: number, elig: Eligible = eligible) => {
    const next = phaseFor(mode, p.fen, plies, elig)
    setFen(p.fen)
    setLine((l) => [...l, p])
    setMissesHere(0)
    setGradedHere(false)
    setHint(0)
    setPhase(next)
    if (next === 'done') setStats((s) => ({ ...s, lines: s.lines + 1, perfectLines: s.perfectLines + (lineMistakes === 0 ? 1 : 0) }))
  }

  /** Start a line from one of the focus's positions (review prefers ones with due work after them). */
  const startLine = (m: Mode = mode, from: Start[] = starts) => {
    setMode(m)
    setLineMistakes(0)
    setFeedback(null)
    setMissesHere(0)
    setGradedHere(false)
    setHint(0)
    const start =
      m === 'review'
        ? pickStart(from, (s) => countEligibleAhead(idx, s.fen, eligible))
        : pickStart(from, (s) => countLeaves(idx, s.fen))
    if (!start) {
      setFen(from[0]?.fen ?? START_FEN)
      setLine(from[0]?.moves ?? [])
      setSetupPlies(from[0]?.moves.length ?? 0)
      setPhase(m === 'review' && from.length ? 'finished' : 'empty')
      return
    }
    setFen(start.fen)
    setLine(start.moves)
    setSetupPlies(start.moves.length)
    setPhase(phaseFor(m, start.fen, start.moves.length, eligible))
  }

  const status = edges && storedCards ? reviewStatus(edges.filter((e) => scope.has(e.fromFen)), cards, color, now) : null
  const newLeft = status ? Math.min(status.new, NEW_PER_SESSION - newIntroduced) : 0
  const ready = !!edges && !!storedCards && !!folders
  const reviewReady = (status?.due ?? 0) + newLeft

  const begin = (m: Mode) => {
    if (m === 'review') setSessionTotal(graded.size + reviewReady)
    startLine(m)
  }

  // The app plays the opponent's moves after a short pause.
  useEffect(() => {
    if (phase !== 'opponent') return
    const timer = setTimeout(() => {
      const reply = review ? pickReviewReply(idx, fen, eligible) : pickOpponentMove(idx, fen)
      const p = reply && playMove(fen, reply.san)
      if (p) advance(p, line.length + 1)
      else setPhase('done')
    }, OPPONENT_DELAY_MS)
    return () => clearTimeout(timer)
    // advance/line/eligible are read fresh each time phase or position changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, fen, idx])

  const key = normalizeFen(fen)
  const expected = phase === 'you' ? expectedMoves(idx, fen) : []
  const currentCard = cards.get(key)
  // In review, a position you've never studied is taught first: the answer is shown.
  const learning = review && phase === 'you' && !currentCard && !gradedHere

  const onMove = (from: string, to: string) => {
    if (phase !== 'you') return false
    const p = playMove(fen, { from, to })
    if (!p) return false
    const match = expected.find((e) => e.san === p.san)

    if (!match) {
      if (missesHere === 0 && !learning) setLineMistakes((n) => n + 1)
      setMissesHere((m) => m + 1)
      // Two misses: show the answer.
      if (missesHere >= 1) setHint(2)
      setFeedback({ kind: 'wrong', san: p.san, square: p.to, atFen: fen })
      if (review && currentCard && !gradedHere) {
        grade(key, 'wrong')
        setStats((s) => ({ ...s, reviewed: s.reviewed + 1 }))
      }
      return false
    }

    let cardMap = cards
    let newCount = newIntroduced
    let note: string | undefined
    if (review && !gradedHere) {
      if (!currentCard) {
        cardMap = grade(key, 'learned')
        newCount++
        setNewIntroduced(newCount)
        setStats((s) => ({ ...s, learned: s.learned + 1 }))
        note = 'New move learned.'
      } else if (isDue(currentCard)) {
        cardMap = grade(key, hint >= 1 ? 'hard' : 'correct')
        setStats((s) => ({ ...s, reviewed: s.reviewed + 1, remembered: s.remembered + 1 }))
        note = `Next review ${formatDue(cardMap.get(key)!.due)}.`
      }
    }
    setStats((s) => ({ ...s, moves: s.moves + 1, firstTry: s.firstTry + (missesHere === 0 && hint === 0 ? 1 : 0) }))
    setFeedback({
      kind: 'right',
      san: p.san,
      square: p.to,
      atFen: p.fen,
      comment: match.comment,
      alternatives: expected.filter((e) => e !== match).map((e) => e.san),
      note,
    })
    advance(p, line.length + 1, makeEligible(cardMap, newCount))
    return true
  }

  const giveHint = () => {
    if (phase !== 'you' || learning || hint >= 2) return
    if (hint === 1) revealAnswer()
    else setHint(1)
  }
  const revealAnswer = () => {
    if (phase !== 'you' || learning) return
    setHint(2)
    if (review && currentCard && !gradedHere) {
      grade(key, 'wrong')
      setStats((s) => ({ ...s, reviewed: s.reviewed + 1 }))
      if (missesHere === 0) setLineMistakes((n) => n + 1)
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLSelectElement) return
      if (e.key === 'Enter') {
        if (phase === 'idle') begin(reviewReady > 0 ? 'review' : 'practice')
        else if (phase === 'done') startLine()
        else if (phase === 'finished') begin('practice')
        else return
      } else if (e.key === 'h' || e.key === 'H') giveHint()
      else if (e.key === ' ' && phase === 'you') revealAnswer()
      else if (e.key === ' ' && phase === 'done') startLine()
      else if (e.key === 'Escape') location.hash = href('build', repId)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Before starting, the board shows where lines will begin.
  const preview = phase === 'idle' ? (starts[0] ?? null) : undefined
  const boardFen = preview !== undefined ? (preview?.fen ?? START_FEN) : fen
  const lastMove = preview !== undefined ? (preview?.moves.at(-1) ?? null) : (line.at(-1) ?? null)

  const showArrows = hint >= 2 || learning
  const arrows: Arrow[] = showArrows
    ? expected.flatMap((e) => {
        const p = playMove(fen, e.san)
        const isMainline = movesFrom(idx, fen)[0]?.id === e.id
        return p ? [{ startSquare: p.from, endSquare: p.to, color: arrowColorFor(e, isMainline) }] : []
      })
    : []
  const hints = hint === 1 ? [...new Set(expected.flatMap((e) => playMove(fen, e.san)?.from ?? []))] : []
  const fresh = feedback && feedback.atFen === fen ? feedback : null
  const badges: Badge[] = fresh ? [{ square: fresh.square, kind: fresh.kind }] : []

  const accuracy = stats.moves ? Math.round((100 * stats.firstTry) / stats.moves) : null
  const progress = review && sessionTotal ? Math.min(1, graded.size / sessionTotal) : 0
  const counter =
    phase === 'idle' || phase === 'empty'
      ? ''
      : review
        ? `${Math.min(graded.size, sessionTotal)} / ${sessionTotal}`
        : `Line ${stats.lines + (phase === 'done' ? 0 : 1)}${accuracy != null ? ` · ${accuracy}%` : ''}`

  const noMoves = edges && mine.size === 0
  const picker = folders && (
    <label className="focus-picker">
      <span className="sr-only">What to train</span>
      <select
        value={JSON.stringify(focus)}
        onChange={(e) => {
          setStoredFocus(JSON.parse(e.target.value) as Focus)
          setPhase('idle')
        }}
      >
        <option value="null">All lines</option>
        {focus && 'path' in focus && <option value={JSON.stringify(focus)}>This position: {formatLine(focus.path)}</option>}
        {folderOptions(folders, undefined, 0)}
      </select>
      <Icon name="chevron" size={16} />
    </label>
  )

  return (
    <div className="train">
      <div className="progress" aria-hidden="true"><i style={{ width: `${progress * 100}%` }} /></div>
      <header className="train-bar">
        <a className="icon-btn" href={href('build', repId)} aria-label="Back to Build (Esc)" title="Back to Build (Esc)">
          <Icon name="close" />
        </a>
        <span className="train-title">
          {phase === 'idle' || phase === 'empty' ? 'Train' : review ? 'Review' : 'Practice'} · {repertoire.name}
          {focusName && phase !== 'idle' ? ` · ${focusName}` : ''}
        </span>
        <b className="train-count">{counter}</b>
      </header>

      <div className="train-board">
        <Board
          fen={boardFen}
          orientation={color}
          onMove={onMove}
          arrows={arrows}
          lastMove={lastMove}
          disabled={phase !== 'you'}
          badges={badges}
          hints={hints}
          glow={fresh?.kind}
        />
      </div>

      <div className="train-text">
        {noMoves ? (
          <>
            <p className="prompt">Nothing to train yet</p>
            <p className="sub">This repertoire has no {color} moves yet. Add some lines first.</p>
            <a className="primary button" href={href('build', repId)}>Go to Build</a>
          </>
        ) : phase === 'idle' ? (
          <>
            <p className="prompt">
              {reviewReady > 0
                ? [status?.due ? `${status.due} due` : '', newLeft ? `${newLeft} new` : ''].filter(Boolean).join(' · ')
                : 'Nothing due'}
            </p>
            <p className="sub">
              {reviewReady > 0
                ? 'Lines are played from the start. Due moves come first; new ones are shown with an arrow.'
                : status?.nextDue
                  ? `Next review ${formatDue(status.nextDue)}. Practice any time: it doesn't change your schedule.`
                  : 'Practice plays random lines and doesn\u2019t change your schedule.'}
            </p>
            <div className="train-actions">
              {reviewReady > 0 ? (
                <>
                  <button className="primary" onClick={() => begin('review')} disabled={!ready}>Start review <kbd>↵</kbd></button>
                  <button className="quiet" onClick={() => begin('practice')} disabled={!ready}>Practice instead</button>
                </>
              ) : (
                <button className="primary" onClick={() => begin('practice')} disabled={!ready}>Practice <kbd>↵</kbd></button>
              )}
              {picker}
            </div>
          </>
        ) : phase === 'empty' ? (
          <>
            <p className="prompt">Nothing to train here</p>
            <p className="sub">There are no moves after {focusName ?? 'the start'} yet.</p>
            <div className="train-actions">
              <a className="primary button" href={href('build', repId)}>Go to Build</a>
              {picker}
            </div>
          </>
        ) : phase === 'finished' ? (
          <>
            <p className="prompt">All caught up</p>
            <p className="sub">
              {stats.reviewed + stats.learned > 0
                ? `${stats.reviewed} reviewed, ${stats.remembered} remembered, ${stats.learned} new learned.`
                : 'Nothing is due right now.'}{' '}
              {status?.nextDue && `Next review ${formatDue(status.nextDue)}.`}
              {status && status.new > 0 && newLeft === 0 && ` ${status.new} new moves wait for your next session.`}
            </p>
            <div className="train-actions">
              {reviewReady > 0 && <button className="primary" onClick={() => begin('review')}>Continue review ({reviewReady})</button>}
              <button className={reviewReady > 0 ? 'quiet' : 'primary'} onClick={() => begin('practice')}>
                Practice freely {reviewReady > 0 ? '' : <kbd>↵</kbd>}
              </button>
              <a className="quiet button" href={href('build', repId)}>Back to Build</a>
            </div>
          </>
        ) : (
          <>
            <p className="prompt">
              {phase === 'done'
                ? lineMistakes === 0
                  ? 'Line complete'
                  : `Line complete · ${lineMistakes} mistake${lineMistakes > 1 ? 's' : ''}`
                : learning
                  ? 'New move'
                  : 'Your move'}
            </p>
            <p className={`sub${fresh?.kind === 'wrong' ? ' bad' : ''}`}>
              {learning
                ? `Play the arrow.${expected.find((e) => e.comment)?.comment ? ` ${expected.find((e) => e.comment)!.comment}` : ''}`
                : feedback?.kind === 'wrong' && phase === 'you'
                  ? hint >= 2
                    ? `Not ${feedback.san}. Follow the arrow.`
                    : `Not ${feedback.san}. Try again.`
                  : feedback?.kind === 'right'
                    ? `✓ ${feedback.san}.${feedback.comment ? ` ${feedback.comment}` : ''}${feedback.alternatives.length ? ` Also in your repertoire: ${feedback.alternatives.join(', ')}.` : ''}${feedback.note && !feedback.comment ? ` ${feedback.note}` : ''}`
                    : phase === 'opponent'
                      ? '\u00a0'
                      : hint === 1
                        ? 'The outlined piece moves.'
                        : '\u00a0'}
            </p>
            <ol className="train-line" aria-label="This line">
              {line.map((m, i) => (
                <li key={i} className={i < setupPlies ? 'setup' : ''}>
                  {(i % 2 === 0 || i === 0) && <span className="num">{moveNumberLabel(i, i === 0)}</span>}
                  {m.san}
                </li>
              ))}
              {phase === 'you' && (
                <li className="ask">
                  {line.length % 2 === 0 && <span className="num">{moveNumberLabel(line.length)}</span>}?
                </li>
              )}
            </ol>
            <div className="train-actions">
              {phase === 'done' && <button className="primary" onClick={() => startLine()}>Next line <kbd>↵</kbd></button>}
              {phase === 'you' && !learning && hint < 2 && (
                <>
                  <button className="quiet" onClick={giveHint}>{hint === 0 ? 'Hint' : 'Show answer'} <kbd>{hint === 0 ? 'H' : 'Space'}</kbd></button>
                  {hint === 0 && <button className="quiet" onClick={revealAnswer}>Show answer <kbd>Space</kbd></button>}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
