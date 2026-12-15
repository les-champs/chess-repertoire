import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Arrow } from 'react-chessboard'
import { Board } from '../components/Board'
import { FocusPicker } from '../components/FocusPicker'
import { moveNumberLabel, normalizeFen, playMove, sideToMove, START_FEN, type PlayedMove } from '../lib/chess'
import { db, saveCard, type Repertoire } from '../lib/db'
import { expectedMoves, pickOpponentMove } from '../lib/drill'
import { countEligibleAhead, myPositions, pickReviewReply, reviewStatus, type Eligible } from '../lib/review'
import { formatDue, isDue, schedule, type Card, type Outcome } from '../lib/srs'
import { countLeaves, indexEdges, movesFrom } from '../lib/tree'
import { focusPositions, focusStarts, pickStart, playableStarts, resolveFocus, type Focus, type Start } from '../lib/focus'
import { arrowColorFor } from '../lib/arrows'
import { useNow } from '../lib/useNow'
import { useStoredState } from '../lib/useStoredState'

/**
 * practice: random lines, nothing is recorded.
 * review:   spaced repetition. Lines are steered towards positions that are due,
 *           new moves are taught (arrow shown), and every answer is scheduled.
 */
export type DrillMode = 'practice' | 'review'

type Phase = 'idle' | 'you' | 'opponent' | 'done' | 'finished' | 'empty'
type Feedback =
  | { kind: 'right'; san: string; comment?: string; alternatives: string[]; note?: string }
  | { kind: 'wrong'; san: string }
  | null

const MAX_PLIES = 200
const OPPONENT_DELAY_MS = 450
export const NEW_PER_SESSION = 10

const EMPTY_STATS = { lines: 0, perfectLines: 0, moves: 0, firstTry: 0, reviewed: 0, remembered: 0, learned: 0 }

export function Drill({ repertoire, mode, nav }: { repertoire: Repertoire; mode: DrillMode; nav: ReactNode }) {
  const repId = repertoire.id!
  const color = repertoire.color
  const review = mode === 'review'
  const edges = useLiveQuery(() => db.moves.where('repertoireId').equals(repId).toArray(), [repId])
  const storedCards = useLiveQuery(() => db.cards.where('repertoireId').equals(repId).toArray(), [repId])
  const idx = useMemo(() => indexEdges(edges ?? []), [edges])
  const mine = useMemo(() => myPositions(edges ?? [], color), [edges, color])
  const folders = useLiveQuery(() => db.folders.where('repertoireId').equals(repId).sortBy('order'), [repId])

  // What to drill: all lines, a folder or one shortcut (shared by Practice and Review).
  const [storedFocus, setStoredFocus] = useStoredState<Focus>(`focus-${repId}`, null)
  const focus = resolveFocus(folders ?? [], storedFocus)
  const startsFor = (f: Focus) => playableStarts(idx, focusStarts(folders ?? [], f))
  const starts = startsFor(focus)
  // Positions in focus: only these count towards what's due and new.
  const scope = focusPositions(idx, starts)
  const focusFolder = focus && folders?.find((f) => f.id === focus.folderId)
  const focusName = focusFolder
    ? (focus.shortcutId && focusFolder.shortcuts.find((s) => s.id === focus.shortcutId)?.name) || focusFolder.name
    : null

  // Cards graded this session, applied right away (the database copy catches up a moment later).
  const [localCards, setLocalCards] = useState<Map<string, Card>>(new Map())
  const [newIntroduced, setNewIntroduced] = useState(0)
  const now = useNow()

  const cards = useMemo(() => {
    const m = new Map<string, Card>((storedCards ?? []).map((c) => [c.fen, c]))
    for (const [fen, c] of localCards) m.set(fen, c)
    return m
  }, [storedCards, localCards])

  const [fen, setFen] = useState(START_FEN)
  const [line, setLine] = useState<PlayedMove[]>([])
  const [phase, setPhase] = useState<Phase>('idle')
  const [feedback, setFeedback] = useState<Feedback>(null)
  const [missesHere, setMissesHere] = useState(0)
  const [gradedHere, setGradedHere] = useState(false)
  const [showAnswer, setShowAnswer] = useState(false)
  const [stats, setStats] = useState(EMPTY_STATS)
  const [lineMistakes, setLineMistakes] = useState(0)
  // How many moves at the start of the line were played for you, to reach the shortcut's position.
  const [setupPlies, setSetupPlies] = useState(0)

  /** Is this position worth reviewing now? Due, or new while today's new-move allowance lasts. */
  const makeEligible =
    (cardMap: Map<string, Card>, newCount: number): Eligible =>
    (f) => {
      if (!mine.has(f) || !scope.has(f)) return false
      const card = cardMap.get(f)
      return card ? isDue(card) : newCount < NEW_PER_SESSION
    }
  const eligible = makeEligible(cards, newIntroduced)

  const phaseFor = (f: string, plies: number, elig: Eligible): Phase => {
    if (plies >= MAX_PLIES || movesFrom(idx, f).length === 0) return 'done'
    if (review && countEligibleAhead(idx, f, elig) === 0) return 'done'
    return sideToMove(f) === color ? 'you' : 'opponent'
  }

  const grade = (key: string, outcome: Outcome): Map<string, Card> => {
    const next = schedule(cards.get(key), outcome)
    setLocalCards((m) => new Map(m).set(key, next))
    setGradedHere(true)
    void saveCard({ ...next, repertoireId: repId, fen: key })
    const merged = new Map(cards)
    merged.set(key, next)
    return merged
  }

  /** Move to a new position and work out what happens next. */
  const advance = (p: PlayedMove, plies: number, elig: Eligible = eligible) => {
    const next = phaseFor(p.fen, plies, elig)
    setFen(p.fen)
    setLine((l) => [...l, p])
    setMissesHere(0)
    setGradedHere(false)
    setShowAnswer(false)
    setPhase(next)
    if (next === 'done') {
      const perfect = lineMistakes === 0
      setStats((s) => ({ ...s, lines: s.lines + 1, perfectLines: s.perfectLines + (perfect ? 1 : 0) }))
    }
  }

  /** Start a line from one of the focus's positions (review prefers ones with due work after them). */
  const startLine = (from: Start[] = starts) => {
    setLineMistakes(0)
    setFeedback(null)
    setMissesHere(0)
    setGradedHere(false)
    setShowAnswer(false)
    const start = review
      ? pickStart(from, (s) => countEligibleAhead(idx, s.fen, eligible))
      : pickStart(from, (s) => countLeaves(idx, s.fen))
    if (!start) {
      setFen(START_FEN)
      setLine([])
      setSetupPlies(0)
      setPhase(review && from.length ? 'finished' : 'empty')
      return
    }
    setFen(start.fen)
    setLine(start.moves)
    setSetupPlies(start.moves.length)
    setPhase(phaseFor(start.fen, start.moves.length, eligible))
  }

  const changeFocus = (f: Focus) => {
    setStoredFocus(f)
    // A line in progress restarts from the new choice.
    if (phase !== 'idle') startLine(startsFor(f))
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

  // Enter / space starts the next line.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'Enter' || e.key === ' ') && (phase === 'idle' || phase === 'done')) {
        e.preventDefault()
        startLine()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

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
      if (missesHere >= 1) setShowAnswer(true)
      setFeedback({ kind: 'wrong', san: p.san })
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
        note = 'New move learned. It will come back soon.'
      } else if (isDue(currentCard)) {
        cardMap = grade(key, 'correct')
        setStats((s) => ({ ...s, reviewed: s.reviewed + 1, remembered: s.remembered + 1 }))
        note = `Next review ${formatDue(cardMap.get(key)!.due)}.`
      }
    }
    setStats((s) => ({ ...s, moves: s.moves + 1, firstTry: s.firstTry + (missesHere === 0 ? 1 : 0) }))
    setFeedback({
      kind: 'right',
      san: p.san,
      comment: match.comment,
      alternatives: expected.filter((e) => e !== match).map((e) => e.san),
      note,
    })
    advance(p, line.length + 1, makeEligible(cardMap, newCount))
    return true
  }

  const revealAnswer = () => {
    setShowAnswer(true)
    if (review && currentCard && !gradedHere) {
      grade(key, 'wrong')
      setStats((s) => ({ ...s, reviewed: s.reviewed + 1 }))
      if (missesHere === 0) setLineMistakes((n) => n + 1)
    }
  }

  const arrows: Arrow[] =
    showAnswer || learning
      ? expected.flatMap((e) => {
          const p = playMove(fen, e.san)
          const isMainline = movesFrom(idx, fen)[0]?.id === e.id
          return p ? [{ startSquare: p.from, endSquare: p.to, color: arrowColorFor(e, isMainline) }] : []
        })
      : []

  if (edges && mine.size === 0) {
    return (
      <div className="panel empty-state">
        <p>
          This repertoire has no {color} moves yet, so there's nothing to {review ? 'review' : 'practice'}. Add some
          lines in the builder first.
        </p>
        <a className="button primary" href={`#/build/${repId}`}>Open builder</a>
      </div>
    )
  }

  const status = edges && storedCards ? reviewStatus(edges.filter((e) => scope.has(e.fromFen)), cards, color, now) : null
  const newLeft = status ? Math.min(status.new, NEW_PER_SESSION - newIntroduced) : 0
  const accuracy = stats.moves ? Math.round((100 * stats.firstTry) / stats.moves) : null
  const ready = !!edges && !!storedCards && !!folders

  return (
    <div className="workspace with-menu">
      <aside className="menu-column">
        {nav}
        {folders && <FocusPicker repertoireId={repId} folders={folders} focus={focus} onChange={changeFocus} />}
      </aside>

      <section className="board-column">
        <Board
          fen={fen}
          orientation={color}
          onMove={onMove}
          arrows={arrows}
          lastMove={line.at(-1)}
          disabled={phase !== 'you'}
        />
      </section>

      <section className="side-panel">
        {review && status && (
          <div className="panel due-bar">
            <span><strong>{status.due}</strong> due</span>
            <span><strong>{newLeft}</strong> new this session</span>
            <span className="muted">{status.learned} of {status.learned + status.new} learned</span>
          </div>
        )}

        <div className="panel drill-status">
          {focusName && phase !== 'empty' && (
            <p className="focus-label muted small">
              Drilling <strong>{focusName}</strong>{starts.length > 1 && ` (${starts.length} positions)`}
            </p>
          )}
          {phase === 'empty' && (
            <>
              <p className="prompt">Nothing to drill here yet.</p>
              <p>
                Your repertoire has no moves after {focusName ? <strong>{focusName}</strong> : 'the start'}. Add some on
                the <a href={`#/build/${repId}`}>Build</a> page, or pick something else on the left.
              </p>
            </>
          )}
          {phase === 'idle' && (
            <>
              {review ? (
                <p>
                  Lines are played from {focusName ? 'the chosen positions' : 'the start'}. The app steers towards moves that are due, and new moves are shown
                  with an arrow the first time. Mistakes bring a move back sooner.
                </p>
              ) : (
                <p>
                  Random lines from your repertoire. The app plays the opponent; you play your {color} moves. Practice
                  doesn't change your review schedule.
                </p>
              )}
              <button className="primary" onClick={() => startLine()} disabled={!ready}>
                {review ? 'Start review' : 'Start practice'}
              </button>
            </>
          )}
          {phase === 'you' &&
            (learning ? (
              <div className="learn">
                <p className="prompt">New move: play the arrow.</p>
                {expected.map((e) => e.comment && <p key={e.id} className="comment">{e.san}: {e.comment}</p>)}
              </div>
            ) : (
              <p className="prompt">Your move.</p>
            ))}
          {phase === 'opponent' && <p className="prompt muted">Opponent is moving…</p>}
          {phase === 'done' && (
            <>
              <p className="prompt">
                {lineMistakes === 0
                  ? '✓ Line complete, no mistakes.'
                  : `Line complete with ${lineMistakes} mistake${lineMistakes > 1 ? 's' : ''}.`}
              </p>
              <button className="primary" onClick={() => startLine()}>Next line (Enter)</button>
            </>
          )}
          {phase === 'finished' && (
            <div className="finished">
              <p className="prompt">All caught up{focusName ? ` in ${focusName}` : ''}.</p>
              <p>
                {stats.reviewed + stats.learned > 0
                  ? `You reviewed ${stats.reviewed} move${stats.reviewed === 1 ? '' : 's'} and learned ${stats.learned} new.`
                  : 'Nothing is due right now.'}{' '}
                {status?.nextDue && `Next review ${formatDue(status.nextDue)}.`}
                {status && status.new > 0 && newLeft === 0 && ` ${status.new} new moves are waiting for your next session.`}
              </p>
              {status && status.due + newLeft > 0 ? (
                <button className="primary" onClick={() => startLine()}>
                  Continue review ({status.due + newLeft} ready)
                </button>
              ) : (
                <a className="button" href={`#/drill/${repId}`}>Practice instead</a>
              )}
            </div>
          )}

          {feedback?.kind === 'wrong' && phase === 'you' && (
            <div className="feedback wrong">
              ✗ {feedback.san} isn't in your repertoire here.{' '}
              {showAnswer || learning ? 'Follow the arrow.' : 'Try again.'}
              {!showAnswer && !learning && (
                <button className="link" onClick={revealAnswer}>Show answer</button>
              )}
            </div>
          )}
          {feedback?.kind === 'right' && phase !== 'finished' && (
            <div className="feedback right">
              ✓ {feedback.san}
              {feedback.alternatives.length > 0 && (
                <span className="muted"> (also in your repertoire: {feedback.alternatives.join(', ')})</span>
              )}
              {feedback.note && <span className="muted"> {feedback.note}</span>}
              {feedback.comment && <p className="comment">{feedback.comment}</p>}
            </div>
          )}
        </div>

        <div className="panel">
          <h3>This line</h3>
          <div className="line">
            {line.length === 0 ? (
              <span className="muted">—</span>
            ) : (
              line.map((m, i) => (
                <span key={i} className={`line-move static${i < setupPlies ? ' setup' : ''}`}>
                  <span className="num">{moveNumberLabel(i, i === 0)}</span>
                  {m.san}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="panel">
          <h3>This session</h3>
          {review ? (
            <dl className="stats">
              <div><dt>Reviewed</dt><dd>{stats.reviewed}</dd></div>
              <div><dt>Remembered</dt><dd>{stats.reviewed ? `${Math.round((100 * stats.remembered) / stats.reviewed)}%` : '—'}</dd></div>
              <div><dt>New learned</dt><dd>{stats.learned}</dd></div>
            </dl>
          ) : (
            <dl className="stats">
              <div><dt>Lines</dt><dd>{stats.lines}</dd></div>
              <div><dt>Perfect lines</dt><dd>{stats.perfectLines}</dd></div>
              <div><dt>First-try accuracy</dt><dd>{accuracy == null ? '—' : `${accuracy}%`}</dd></div>
            </dl>
          )}
        </div>
      </section>
    </div>
  )
}
