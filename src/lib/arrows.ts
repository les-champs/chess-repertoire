import type { MoveEdge } from './tree'

/** Quality marks a move can carry: inaccuracy, mistake, blunder. */
export const MARKS = ['?!', '?', '??'] as const
export type MoveMark = (typeof MARKS)[number]

export const MARK_NAMES: Record<MoveMark, string> = {
  '?!': 'Inaccuracy',
  '?': 'Mistake',
  '??': 'Blunder',
}

/** Arrow colors a move can have. Stored by name so the shades can change later. */
export const ARROW_COLORS = {
  green: 'rgba(32, 140, 80, 0.85)',
  blue: 'rgba(40, 110, 220, 0.8)',
  yellow: 'rgba(235, 190, 20, 0.9)',
  red: 'rgba(210, 45, 45, 0.85)',
  orange: 'rgba(230, 120, 30, 0.85)',
  purple: 'rgba(140, 70, 200, 0.8)',
} as const
export type ArrowColor = keyof typeof ARROW_COLORS
export const ARROW_COLOR_NAMES = Object.keys(ARROW_COLORS) as ArrowColor[]

/** Stockfish's suggestion: gray, so it never looks like a repertoire move. */
export const ENGINE_ARROW = 'rgba(110, 110, 110, 0.7)'

/** The color a move gets without a manual choice: marks first, then main line vs side line. */
export function autoArrowColor(edge: Pick<MoveEdge, 'mark'>, isMainline: boolean): ArrowColor {
  if (edge.mark === '?!') return 'yellow'
  if (edge.mark === '?' || edge.mark === '??') return 'red'
  return isMainline ? 'green' : 'blue'
}

/** The color to draw, honoring a color the user picked for this move. */
export function arrowColorFor(edge: Pick<MoveEdge, 'mark' | 'arrowColor'>, isMainline: boolean): string {
  const name = edge.arrowColor && edge.arrowColor in ARROW_COLORS ? edge.arrowColor : autoArrowColor(edge, isMainline)
  return ARROW_COLORS[name]
}

/** Read a PGN mark ("?!", "??", "⁈"…) or NAG number ($6, $2, $4). Good marks like "!" give undefined. */
export function parseMark(text: string): MoveMark | undefined {
  switch (text) {
    case '?!': case '⁈': case '$6': return '?!'
    case '?': case '$2': return '?'
    case '??': case '⁇': case '$4': return '??'
  }
  return undefined
}
