/** The board's look: Lichess "brown" squares with the Alpha piece set (see public/pieces/CREDITS.md). */
export const BOARD_LIGHT = '#f0d9b5'
export const BOARD_DARK = '#b58863'
export const PIECE_SET = 'alpha'

export const PIECE_CODES = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'] as const

export function pieceUrl(set: string, code: string): string {
  return `${import.meta.env.BASE_URL}pieces/${set}/${code}.svg`
}
