import { useSyncExternalStore } from 'react'

/** A board look: either two flat colours, or a full-board picture (wood, marble…). */
export interface BoardTheme {
  id: string
  name: string
  light: string
  dark: string
  /** File in public/boards/. The flat colours are still used for the swatch and as a fallback. */
  image?: string
}

export const BOARD_THEMES: BoardTheme[] = [
  { id: 'sage', name: 'Sage', light: '#e9e4d4', dark: '#7a9a7e' },
  { id: 'green', name: 'Green', light: '#eeeed2', dark: '#769656' },
  { id: 'brown', name: 'Brown', light: '#f0d9b5', dark: '#b58863' },
  { id: 'blue', name: 'Blue', light: '#dee3e6', dark: '#8ca2ad' },
  { id: 'ice', name: 'Ice', light: '#e8edf9', dark: '#7d94c4' },
  { id: 'purple', name: 'Purple', light: '#efeff5', dark: '#8877b7' },
  { id: 'coral', name: 'Coral', light: '#f5e4d7', dark: '#d08a6d' },
  { id: 'slate', name: 'Slate', light: '#d9d9d9', dark: '#6f7a85' },
  { id: 'night', name: 'Night', light: '#9aa4b1', dark: '#3e4a5b' },
  { id: 'walnut', name: 'Walnut', light: '#e0c39a', dark: '#8a5a3b', image: 'wood4.jpg' },
  { id: 'wood', name: 'Wood', light: '#e3c290', dark: '#a8703f', image: 'wood.jpg' },
  { id: 'light-wood', name: 'Light wood', light: '#e8dccb', dark: '#b88a5c', image: 'wood3.jpg' },
  { id: 'maple', name: 'Maple', light: '#ecd5a8', dark: '#c8975a', image: 'maple.jpg' },
  { id: 'maple2', name: 'Maple 2', light: '#e2c89f', dark: '#c19361', image: 'maple2.jpg' },
  { id: 'marble', name: 'Marble', light: '#c9d1c3', dark: '#6f8a72', image: 'marble.jpg' },
  { id: 'leather', name: 'Leather', light: '#ece4cf', dark: '#a8801c', image: 'leather.jpg' },
]

/** Piece sets in public/pieces/<id>/, from the Lichess project (see public/pieces/CREDITS.md). */
export const PIECE_SETS: { id: string; name: string }[] = [
  { id: 'default', name: 'Classic' },
  { id: 'staunty', name: 'Staunty' },
  { id: 'cburnett', name: 'Cburnett' },
  { id: 'california', name: 'California' },
  { id: 'cardinal', name: 'Cardinal' },
  { id: 'maestro', name: 'Maestro' },
  { id: 'tatiana', name: 'Tatiana' },
  { id: 'fresca', name: 'Fresca' },
  { id: 'chessnut', name: 'Chessnut' },
  { id: 'merida', name: 'Merida' },
  { id: 'alpha', name: 'Alpha' },
  { id: 'companion', name: 'Companion' },
  { id: 'leipzig', name: 'Leipzig' },
]

export const PIECE_CODES = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'] as const

export function pieceUrl(set: string, code: string): string {
  return `${import.meta.env.BASE_URL}pieces/${set}/${code}.svg`
}

export function boardImageUrl(file: string): string {
  return `${import.meta.env.BASE_URL}boards/${file}`
}

// ---- The chosen look, remembered in this browser and shared by every board on the page ----

export interface BoardLook {
  board: string
  pieces: string
}

const KEY = 'boardLook'
const DEFAULT_LOOK: BoardLook = { board: 'sage', pieces: 'default' }
const listeners = new Set<() => void>()

function read(): BoardLook {
  try {
    const raw = localStorage.getItem(KEY)
    const v = raw ? (JSON.parse(raw) as Partial<BoardLook>) : {}
    return {
      board: BOARD_THEMES.some((t) => t.id === v.board) ? v.board! : DEFAULT_LOOK.board,
      pieces: PIECE_SETS.some((p) => p.id === v.pieces) ? v.pieces! : DEFAULT_LOOK.pieces,
    }
  } catch {
    return DEFAULT_LOOK
  }
}

let current = read()

export function setBoardLook(change: Partial<BoardLook>) {
  current = { ...current, ...change }
  localStorage.setItem(KEY, JSON.stringify(current))
  listeners.forEach((l) => l())
}

export function useBoardLook(): BoardLook {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
}

export function boardTheme(id: string): BoardTheme {
  return BOARD_THEMES.find((t) => t.id === id) ?? BOARD_THEMES[0]
}
