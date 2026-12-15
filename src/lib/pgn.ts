import { normalizeFen, playMove, START_FEN } from './chess'
import type { MoveEdge } from './tree'
import { parseMark, type MoveMark } from './arrows'

/** A move in a PGN, with the moves that can follow it (main line first, then side lines). */
export interface PgnNode {
  san: string
  comment?: string
  /** Inaccuracy/mistake/blunder, from "?!"/"?"/"??" or a NAG. */
  mark?: MoveMark
  children: PgnNode[]
}

export interface PgnGame {
  headers: Record<string, string>
  /** First moves of the game: the main line's first move, then alternatives to it. */
  moves: PgnNode[]
}

type Token =
  | { type: 'tag'; key: string; value: string }
  | { type: 'comment'; text: string }
  | { type: 'open' }
  | { type: 'close' }
  | { type: 'result' }
  | { type: 'move'; san: string; mark?: MoveMark }
  | { type: 'nag'; mark?: MoveMark }

const RESULTS = new Set(['1-0', '0-1', '1/2-1/2', '½-½', '*'])

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (/\s/.test(ch)) {
      i++
    } else if (ch === '{') {
      const end = text.indexOf('}', i)
      const stop = end === -1 ? text.length : end
      tokens.push({ type: 'comment', text: text.slice(i + 1, stop) })
      i = stop + 1
    } else if (ch === ';') {
      const end = text.indexOf('\n', i)
      const stop = end === -1 ? text.length : end
      tokens.push({ type: 'comment', text: text.slice(i + 1, stop) })
      i = stop
    } else if (ch === '%' && (i === 0 || text[i - 1] === '\n')) {
      // "%" at the start of a line is an escape line: skip it
      const end = text.indexOf('\n', i)
      i = end === -1 ? text.length : end
    } else if (ch === '[') {
      const m = /^\[\s*(\w+)\s+"((?:[^"\\]|\\.)*)"\s*\]/.exec(text.slice(i))
      if (m) {
        tokens.push({ type: 'tag', key: m[1], value: m[2].replace(/\\(.)/g, '$1') })
        i += m[0].length
      } else {
        i++
      }
    } else if (ch === '(') {
      tokens.push({ type: 'open' })
      i++
    } else if (ch === ')') {
      tokens.push({ type: 'close' })
      i++
    } else if (ch === '$') {
      // NAG such as $2 (mistake). Only the bad-move ones are kept.
      let j = i + 1
      while (j < text.length && /\d/.test(text[j])) j++
      tokens.push({ type: 'nag', mark: parseMark(text.slice(i, j)) })
      i = j
    } else {
      let j = i
      while (j < text.length && !/[\s(){};[]/.test(text[j])) j++
      const word = text.slice(i, j)
      i = j
      if (RESULTS.has(word)) {
        tokens.push({ type: 'result' })
        continue
      }
      // Strip move numbers ("1.", "12...", "1.e4") and annotation marks ("!?", "?!", "!!").
      const noNumber = word.replace(/^\d+\.+/, '')
      const markText = /[!?‼⁇⁈⁉□]+$/u.exec(noNumber)?.[0]
      const san = noNumber
        .replace(/[!?‼⁇⁈⁉□]+$/u, '')
        .replace(/^0-0-0/, 'O-O-O')
        .replace(/^0-0/, 'O-O')
      if (san) tokens.push({ type: 'move', san, mark: markText ? parseMark(markText) : undefined })
    }
  }
  return tokens
}

/** Clean a PGN comment: remove Lichess/Chess.com commands like [%clk 0:05:00] or [%cal Gd2d4]. */
function cleanComment(text: string): string {
  return text.replace(/\[%[^\]]*\]/g, '').replace(/\s+/g, ' ').trim()
}

interface BuildNode extends PgnNode {
  parent: BuildNode | null
}

/** Parse a PGN file (one or more games, with side lines and comments). */
export function parsePgn(text: string): PgnGame[] {
  const games: PgnGame[] = []
  let headers: Record<string, string> = {}
  let root: BuildNode = { san: '', children: [], parent: null }
  let cur = root
  let stack: BuildNode[] = []
  let hasContent = false

  const finish = () => {
    if (hasContent) games.push({ headers, moves: root.children })
    headers = {}
    root = { san: '', children: [], parent: null }
    cur = root
    stack = []
    hasContent = false
  }

  for (const t of tokenize(text)) {
    switch (t.type) {
      case 'tag':
        if (root.children.length) finish() // tags after moves mean a new game began without a result
        headers[t.key] = t.value
        hasContent = true
        break
      case 'move': {
        const node: BuildNode = { san: t.san, ...(t.mark ? { mark: t.mark } : {}), children: [], parent: cur }
        cur.children.push(node)
        cur = node
        hasContent = true
        break
      }
      case 'open':
        // A side line is an alternative to the move just played.
        stack.push(cur)
        cur = cur.parent ?? root
        break
      case 'close':
        if (stack.length) cur = stack.pop()!
        break
      case 'nag':
        if (t.mark && cur !== root) cur.mark = t.mark
        break
      case 'comment': {
        const c = cleanComment(t.text)
        if (c && cur !== root) cur.comment = cur.comment ? `${cur.comment} ${c}` : c
        break
      }
      case 'result':
        if (stack.length === 0) finish()
        break
    }
  }
  finish()
  // Drop parent links so results are plain data.
  const strip = (n: PgnNode): PgnNode => ({
    san: n.san,
    ...(n.comment ? { comment: n.comment } : {}),
    ...(n.mark ? { mark: n.mark } : {}),
    children: n.children.map(strip),
  })
  return games
    .map((g) => ({ headers: g.headers, moves: g.moves.map(strip) }))
    .filter((g) => g.moves.length > 0)
}

export interface PgnImportResult {
  edges: MoveEdge[]
  games: number
  /** Problems worth telling the user about (illegal moves, unsupported games). */
  warnings: string[]
}

/** "1. e4 c6 2. d4", showing only the last `maxPlies` moves of a long line. */
function formatLine(sans: string[], maxPlies: number): string {
  const start = Math.max(0, sans.length - maxPlies)
  const parts = sans.slice(start).map((san, i) => {
    const ply = start + i
    const n = Math.floor(ply / 2) + 1
    if (ply % 2 === 0) return `${n}. ${san}`
    return i === 0 ? `${n}... ${san}` : san
  })
  return (start > 0 ? '… ' : '') + parts.join(' ')
}

function gameLabel(game: PgnGame, index: number): string {
  const name = game.headers.ChapterName ?? game.headers.Event ?? game.headers.White
  return name && name !== '?' ? `Game ${index + 1} (${name})` : `Game ${index + 1}`
}

/**
 * Turn PGN text into repertoire moves. Moves that reach the same position
 * through different games or move orders are merged.
 */
export function pgnToEdges(text: string, repertoireId: number): PgnImportResult {
  const games = parsePgn(text)
  const byKey = new Map<string, MoveEdge>()
  const warnings: string[] = []
  let imported = 0

  games.forEach((game, gi) => {
    const label = gameLabel(game, gi)
    const variant = game.headers.Variant
    if (variant && !/^(standard|chess|from position)$/i.test(variant)) {
      warnings.push(`${label}: skipped (variant "${variant}").`)
      return
    }
    const startFen = game.headers.FEN
    if (startFen && normalizeFen(startFen) !== normalizeFen(START_FEN)) {
      warnings.push(`${label}: skipped because it starts from a custom position, not the normal starting position.`)
      return
    }
    imported++

    const walk = (nodes: PgnNode[], fen: string, ply: number, line: string[]) => {
      for (const node of nodes) {
        const played = playMove(fen, node.san)
        if (!played) {
          const moveNo = `${Math.floor(ply / 2) + 1}${ply % 2 ? '...' : '.'}`
          const after = line.length ? ` after ${formatLine(line, 6)}` : ''
          warnings.push(`${label}: couldn't play ${moveNo}${node.san}${after}; that line was cut there.`)
          continue
        }
        const fromFen = normalizeFen(fen)
        const key = `${fromFen}|${played.san}`
        const existing = byKey.get(key)
        if (existing) {
          if (node.comment && !existing.comment) existing.comment = node.comment
          if (node.mark && !existing.mark) existing.mark = node.mark
        } else {
          byKey.set(key, {
            repertoireId,
            fromFen,
            toFen: normalizeFen(played.fen),
            san: played.san,
            ...(node.comment ? { comment: node.comment } : {}),
            ...(node.mark ? { mark: node.mark } : {}),
          })
        }
        walk(node.children, played.fen, ply + 1, [...line, played.san])
      }
    }
    walk(game.moves, START_FEN, 0, [])
  })

  if (games.length === 0) warnings.push('No moves found in that PGN.')
  return { edges: [...byKey.values()], games: imported, warnings }
}
