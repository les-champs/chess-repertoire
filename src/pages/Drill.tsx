import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Arrow } from 'react-chessboard'
import { Board } from '../components/Board'
import { moveNumberLabel, playMove, sideToMove, START_FEN, type PlayedMove } from '../lib/chess'
import { db, type Repertoire } from '../lib/db'
import { expectedMoves, pickOpponentMove } from '../lib/drill'
import { indexEdges, movesFrom, type EdgeIndex } from '../lib/tree'

type Phase = 'idle' | 'you' | 'opponent' | 'done'
type Feedback =
  | { kind: 'right'; san: string; comment?: string; alternatives: string[] }
  | { kind: 'wrong'; san: string }
  | null

const MAX_PLIES = 200
const OPPONENT_DELAY_MS = 450

function phaseFor(idx: EdgeIndex, fen: string, color: Repertoire['color'], plies: number): Phase {
  if (plies >= MAX_PLIES || movesFrom(idx, fen).length === 0) return 'done'
  return sideToMove(fen) === color ? 'you' : 'opponent'
}

export function Drill({ repertoire }: { repertoire: Repertoire }) {
  const repId = repertoire.id!
  const edges = useLiveQuery(() => db.moves.where('repertoireId').equals(repId).toArray(), [repId])
  const idx = useMemo(() => indexEdges(edges ?? []), [edges])

  const [fen, setFen] = useState(START_FEN)
  const [line, setLine] = useState<PlayedMove[]>([])
  const [phase, setPhase] = useState<Phase>('idle')
  const [feedback, setFeedback] = useState<Feedback>(null)
  const [missesHere, setMissesHere] = useState(0)
  const [showAnswer, setShowAnswer] = useState(false)
  const [stats, setStats] = useState({ lines: 0, perfectLines: 0, moves: 0, firstTry: 0 })
  const [lineMistakes, setLineMistakes] = useState(0)

  const hasMyMoves = (edges ?? []).some((e) => sideToMove(e.fromFen) === repertoire.color)

  /** Move to a new position and work out what happens next. */
  const advance = (p: PlayedMove, plies: number) => {
    const next = phaseFor(idx, p.fen, repertoire.color, plies)
    setFen(p.fen)
    setLine((l) => [...l, p])
    setMissesHere(0)
    setShowAnswer(false)
    setPhase(next)
    if (next === 'done') {
      const perfect = lineMistakes === 0
      setStats((s) => ({ ...s, lines: s.lines + 1, perfectLines: s.perfectLines + (perfect ? 1 : 0) }))
    }
  }

  const startLine = () => {
    setLineMistakes(0)
    setFen(START_FEN)
    setLine([])
    setFeedback(null)
    setMissesHere(0)
    setShowAnswer(false)
    setPhase(phaseFor(idx, START_FEN, repertoire.color, 0))
  }

  // The app plays the opponent's moves after a short pause.
  useEffect(() => {
    if (phase !== 'opponent') return
    const timer = setTimeout(() => {
      const reply = pickOpponentMove(idx, fen)
      const p = reply && playMove(fen, reply.san)
      if (p) advance(p, line.length + 1)
    }, OPPONENT_DELAY_MS)
    return () => clearTimeout(timer)
    // advance/line are read fresh each time phase or position changes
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

  const expected = phase === 'you' ? expectedMoves(idx, fen) : []

  const onMove = (from: string, to: string) => {
    if (phase !== 'you') return false
    const p = playMove(fen, { from, to })
    if (!p) return false
    const match = expected.find((e) => e.san === p.san)
    if (!match) {
      if (missesHere === 0) setLineMistakes((n) => n + 1)
      setMissesHere((m) => m + 1)
      if (missesHere >= 1) setShowAnswer(true)
      setFeedback({ kind: 'wrong', san: p.san })
      return false
    }
    setStats((s) => ({ ...s, moves: s.moves + 1, firstTry: s.firstTry + (missesHere === 0 ? 1 : 0) }))
    setFeedback({
      kind: 'right',
      san: p.san,
      comment: match.comment,
      alternatives: expected.filter((e) => e !== match).map((e) => e.san),
    })
    advance(p, line.length + 1)
    return true
  }

  const arrows: Arrow[] = showAnswer
    ? expected.flatMap((e) => {
        const p = playMove(fen, e.san)
        return p ? [{ startSquare: p.from, endSquare: p.to, color: 'rgba(32, 140, 80, 0.85)' }] : []
      })
    : []

  if (edges && !hasMyMoves) {
    return (
      <div className="panel empty-state">
        <p>
          This repertoire has no {repertoire.color} moves yet, so there's nothing to drill. Add some lines in the
          builder first.
        </p>
        <a className="button primary" href={`#/build/${repId}`}>Open builder</a>
      </div>
    )
  }

  const accuracy = stats.moves ? Math.round((100 * stats.firstTry) / stats.moves) : null

  return (
    <div className="workspace">
      <section className="board-column">
        <Board
          fen={fen}
          orientation={repertoire.color}
          onMove={onMove}
          arrows={arrows}
          lastMove={line.at(-1)}
          disabled={phase !== 'you'}
        />
      </section>

      <section className="side-panel">
        <div className="panel drill-status">
          {phase === 'idle' && (
            <>
              <p>
                The app plays the opponent's moves. You play your {repertoire.color} repertoire moves until the line
                ends.
              </p>
              <button className="primary" onClick={startLine} disabled={!edges}>Start drilling</button>
            </>
          )}
          {phase === 'you' && <p className="prompt">Your move.</p>}
          {phase === 'opponent' && <p className="prompt muted">Opponent is moving…</p>}
          {phase === 'done' && (
            <>
              <p className="prompt">
                {lineMistakes === 0
                  ? '✓ Line complete, no mistakes.'
                  : `Line complete with ${lineMistakes} mistake${lineMistakes > 1 ? 's' : ''}.`}
              </p>
              <button className="primary" onClick={startLine}>Next line (Enter)</button>
            </>
          )}

          {feedback?.kind === 'wrong' && phase === 'you' && (
            <div className="feedback wrong">
              ✗ {feedback.san} isn't in your repertoire here.{' '}
              {showAnswer ? 'The answer is shown on the board.' : 'Try again.'}
              {!showAnswer && (
                <button className="link" onClick={() => setShowAnswer(true)}>Show answer</button>
              )}
            </div>
          )}
          {feedback?.kind === 'right' && (
            <div className="feedback right">
              ✓ {feedback.san}
              {feedback.alternatives.length > 0 && (
                <span className="muted"> (also in your repertoire: {feedback.alternatives.join(', ')})</span>
              )}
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
                <span key={i} className="line-move static">
                  <span className="num">{moveNumberLabel(i, i === 0)}</span>
                  {m.san}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="panel">
          <h3>This session</h3>
          <dl className="stats">
            <div><dt>Lines</dt><dd>{stats.lines}</dd></div>
            <div><dt>Perfect lines</dt><dd>{stats.perfectLines}</dd></div>
            <div><dt>First-try accuracy</dt><dd>{accuracy == null ? '—' : `${accuracy}%`}</dd></div>
          </dl>
        </div>
      </section>
    </div>
  )
}
