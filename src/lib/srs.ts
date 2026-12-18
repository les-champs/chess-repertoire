import { createEmptyCard, fsrs, Rating, type Card } from 'ts-fsrs'

/**
 * Spaced repetition, using FSRS (the scheduler in modern Anki).
 *
 * One card is kept for each position where it's your turn and your
 * repertoire has a move. Grading is automatic:
 * - learned: a new move was shown and you played it -> first learning step
 * - correct: right on the first try -> Good
 * - hard:    right after a hint (the piece to move was shown) -> Hard
 * - wrong:   a wrong move, or you asked for the answer -> Again
 */
const scheduler = fsrs({ enable_fuzz: true })

export type { Card }

export interface CardRecord extends Card {
  repertoireId: number
  /** Normalized FEN of the position. */
  fen: string
}

export type Outcome = 'learned' | 'correct' | 'hard' | 'wrong'

export function schedule(prev: Card | undefined, outcome: Outcome, now = new Date()): Card {
  const base: Card = prev ?? createEmptyCard<Card>(now)
  const grade = outcome === 'wrong' ? Rating.Again : outcome === 'hard' ? Rating.Hard : Rating.Good
  return scheduler.next(base, now, grade).card
}

export function isDue(card: Pick<Card, 'due'>, now = new Date()): boolean {
  return card.due.getTime() <= now.getTime()
}

/** "now", "in under a minute", "in 5 min", "in 3 h", "in 4 days". */
export function formatDue(due: Date, now = new Date()): string {
  const ms = due.getTime() - now.getTime()
  if (ms <= 0) return 'now'
  const minutes = Math.ceil(ms / 60000)
  if (minutes <= 1) return 'in under a minute'
  if (minutes < 60) return `in ${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `in ${hours} h`
  const days = Math.round(hours / 24)
  return `in ${days} day${days === 1 ? '' : 's'}`
}
