import { useEffect, useMemo, useState } from 'react'
import type { Arrow } from 'react-chessboard'
import type { Badge } from '../components/Board'
import { arrowColorFor } from './arrows'
import { normalizeFen, playMove, sideToMove, START_FEN, type PlayedMove } from './chess'
import { saveCard } from './db'
import { expectedMoves, pickOpponentMove } from './drill'
import { focusPositions, focusStarts, pickStart, playableStarts, resolveFocus, type Focus, type Start } from './focus'
import { countEligibleAhead, myPositions, pickReviewReply, reviewStatus, type Eligible } from './review'
import { formatDue, isDue, schedule, type Card, type Outcome } from './srs'
import { countLeaves, movesFrom } from './tree'
import type { Shelf } from './useLibrary'
import { useNow } from './useNow'

/**
 * Training, on the same page as building.
 * review:   spaced repetition. Lines are steered towards positions that are due,
 *           new moves are taught (arrow shown), and every answer is scheduled.
 * practice: random lines, nothing is recorded.
 */
export type Mode = 'review' | 'practice'
type Phase = 'idle' | 'you' | 'opponent' | 'done' | 'finished' | 'empty'
type Feedback =
  | { kind: 'right'; san: string; square: string; atFen: string; comment?: string; alternatives: string[]; note?: string }
  | { kind: 'wrong'; san: string; square: string; atFen: string }
  | null

const MAX_PLIES = 200
const OPPONENT_DELAY_MS = 450
const NEW_PER_SESSION = 10
const EMPTY_STATS = { lines: 0, moves: 0, firstTry: 0, reviewed: 0, remembered: 0, learned: 0 }

/** Runs a session while `session` is set; a different `session` (another opening) starts a new one. */
export function useTrainer(shelf: Shelf, storedFocus: Focus, session: string | null) {
  const { edges, idx, folders, cards: storedCards } = shelf
  const repId = shelf.repertoire.id!
  const color = shelf.repertoire.color
  const mine = useMemo(() => myPositions(edges, color), [edges, color])

  const focus = resolveFocus(folders, storedFocus)
  const starts = playableStarts(idx, focusStarts(folders, focus))
  const scope = focusPositions(idx, starts)

  // Cards graded this session, applied right away (the database copy catches up a moment later).
  // Kept with their repertoire: the same position can be in two of them.
  const [local, setLocal] = useState<{ rep: number; cards: Map<string, Card> }>({ rep: repId, cards: new Map() })
  const now = useNow()
  const cards = useMemo(() => (local.rep === repId ? new Map<string, Card>([...storedCards, ...local.cards]) : storedCards), [storedCards, local, repId])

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
  const [newIntroduced, setNewIntroduced] = useState(0)
  const [sessionTotal, setSessionTotal] = useState(0)
  const [lineMistakes, setLineMistakes] = useState(0)
  // How many moves at the start of the line were played for you, to reach where it starts.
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
    setLocal((l) => ({ rep: repId, cards: new Map(l.rep === repId ? l.cards : []).set(key, next) }))
    setGradedHere(true)
    setGraded((g) => new Set(g).add(key))
    void saveCard({ ...next, repertoireId: repId, fen: key })
    return new Map(cards).set(key, next)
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
    if (next === 'done') setStats((s) => ({ ...s, lines: s.lines + 1 }))
  }

  /** Start a line from one of the focus's positions (review prefers ones with due work after them). */
  const startLine = (m: Mode = mode, from: Start[] = starts, elig: Eligible = eligible) => {
    setMode(m)
    setLineMistakes(0)
    setFeedback(null)
    setMissesHere(0)
    setGradedHere(false)
    setHint(0)
    const start =
      m === 'review' ? pickStart(from, (s) => countEligibleAhead(idx, s.fen, elig)) : pickStart(from, (s) => countLeaves(idx, s.fen))
    const at = start ?? from[0]
    setFen(at?.fen ?? START_FEN)
    setLine(at?.moves ?? [])
    setSetupPlies(at?.moves.length ?? 0)
    if (start) setPhase(phaseFor(m, start.fen, start.moves.length, elig))
    else setPhase(m === 'review' && from.length ? 'finished' : 'empty')
  }

  const status = reviewStatus(edges.filter((e) => scope.has(e.fromFen)), cards, color, now)
  const newLeft = Math.min(status.new, NEW_PER_SESSION - newIntroduced)
  const reviewReady = status.due + newLeft

  const begin = (m: Mode) => {
    if (m === 'review') setSessionTotal(graded.size + reviewReady)
    startLine(m)
  }

  // A new session: what is due first, otherwise practice.
  const [started, setStarted] = useState<string | null>(null)
  if (started !== session) {
    setStarted(session)
    setGraded(new Set())
    setNewIntroduced(0)
    setStats(EMPTY_STATS)
    if (session == null) {
      setPhase('idle')
      setLocal({ rep: repId, cards: new Map() })
    } else {
      const ready = status.due + Math.min(status.new, NEW_PER_SESSION)
      setSessionTotal(ready)
      startLine(ready > 0 ? 'review' : 'practice', starts, makeEligible(cards, 0))
    }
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
      } else if (isDue(currentCard)) {
        cardMap = grade(key, hint >= 1 ? 'hard' : 'correct')
        setStats((s) => ({ ...s, reviewed: s.reviewed + 1, remembered: s.remembered + 1 }))
        note = `Again ${formatDue(cardMap.get(key)!.due)}`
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

  const canHelp = phase === 'you' && !learning && hint < 2
  const showAnswer = () => {
    if (!canHelp) return
    setHint(2)
    if (review && currentCard && !gradedHere) {
      grade(key, 'wrong')
      setStats((s) => ({ ...s, reviewed: s.reviewed + 1 }))
      if (missesHere === 0) setLineMistakes((n) => n + 1)
    }
  }
  /** First the piece to move, then the move. */
  const giveHint = () => {
    if (!canHelp) return
    if (hint === 1) showAnswer()
    else setHint(1)
  }

  const arrows: Arrow[] =
    hint >= 2 || learning
      ? expected.flatMap((e) => {
          const p = playMove(fen, e.san)
          return p ? [{ startSquare: p.from, endSquare: p.to, color: arrowColorFor(e, movesFrom(idx, fen)[0]?.id === e.id) }] : []
        })
      : []
  const hints = hint === 1 ? [...new Set(expected.flatMap((e) => playMove(fen, e.san)?.from ?? []))] : []
  const fresh = feedback && feedback.atFen === fen ? feedback : null
  const badges: Badge[] = fresh ? [{ square: fresh.square, kind: fresh.kind }] : []

  const wrong = phase === 'you' && fresh?.kind === 'wrong'
  const nextDue = status.nextDue ? `Next review ${formatDue(status.nextDue)}` : ''
  const say =
    phase === 'empty'
      ? { text: 'Nothing to train here', more: '' }
      : phase === 'finished'
        ? { text: 'All caught up', more: [stats.reviewed ? `${stats.remembered} of ${stats.reviewed} remembered` : '', stats.learned ? `${stats.learned} learned` : '', nextDue].filter(Boolean).join(' · ') }
        : wrong
          ? { text: `Not ${fresh.san}`, more: '' }
          : {
              text: phase === 'done' ? (lineMistakes ? `Line done · ${lineMistakes} mistake${lineMistakes > 1 ? 's' : ''}` : 'Line done') : phase === 'you' ? (learning ? 'New move' : 'Your move') : '…',
              more: learning
                ? (expected.find((e) => e.comment)?.comment ?? '')
                : feedback?.kind === 'right'
                  ? [feedback.comment, feedback.alternatives.length ? `Or ${feedback.alternatives.join(', ')}` : '', feedback.note].filter(Boolean).join(' · ')
                  : '',
            }

  const accuracy = stats.moves ? Math.round((100 * stats.firstTry) / stats.moves) : null
  const next =
    phase === 'done'
      ? { label: 'Next line', run: () => startLine() }
      : phase === 'finished'
        ? reviewReady > 0
          ? { label: `Review ${reviewReady}`, run: () => begin('review') }
          : { label: 'Practice', run: () => begin('practice') }
        : null

  return {
    fen,
    line,
    setupPlies,
    asking: phase === 'you',
    onMove,
    arrows,
    hints,
    badges,
    glow: fresh?.kind,
    say: { ...say, wrong },
    counter: review ? `${Math.min(graded.size, sessionTotal)} / ${sessionTotal}` : accuracy == null ? '–' : `${accuracy}%`,
    mode,
    setMode: (m: Mode) => m !== mode && begin(m),
    canHint: canHelp && hint === 0,
    canShow: canHelp,
    giveHint,
    showAnswer,
    next,
  }
}
