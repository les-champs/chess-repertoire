import { Chess } from 'chess.js'

/** One of the engine's candidate lines. Scores are from White's point of view. */
export interface EngineLine {
  multipv: number
  depth: number
  /** Centipawns, + is good for White. Undefined when there's a forced mate. */
  cp?: number
  /** Moves to mate: + White mates, - Black mates. */
  mate?: number
  /** Principal variation in UCI notation (e2e4 …). */
  pv: string[]
}

/**
 * Parse a UCI "info" line, e.g.
 * "info depth 18 seldepth 24 multipv 1 score cp 31 nodes 1234 pv e2e4 e7e5 g1f3".
 * Returns null for lines without a usable score and principal variation.
 */
export function parseInfo(line: string, fen: string): EngineLine | null {
  if (!line.startsWith('info ') || /\b(lower|upper)bound\b/.test(line) || !line.includes(' pv ')) return null
  const tokens = line.split(/\s+/)
  const get = (key: string) => {
    const i = tokens.indexOf(key)
    return i >= 0 ? tokens[i + 1] : undefined
  }
  const depth = Number(get('depth'))
  const multipv = Number(get('multipv') ?? 1)
  const scoreAt = tokens.indexOf('score')
  if (!depth || scoreAt < 0) return null
  const kind = tokens[scoreAt + 1]
  const value = Number(tokens[scoreAt + 2])
  // UCI scores are from the side to move: flip for Black so + always means White is better.
  const sign = fen.split(' ')[1] === 'b' ? -1 : 1
  const pv = tokens.slice(tokens.indexOf('pv') + 1)
  if (kind === 'cp') return { depth, multipv, cp: sign * value, pv }
  if (kind === 'mate') return { depth, multipv, mate: sign * value, pv }
  return null
}

/** "+0.34", "-1.20", "#3", "#-2". */
export function formatScore(line: Pick<EngineLine, 'cp' | 'mate'>): string {
  if (line.mate != null) return `#${line.mate}`
  const pawns = (line.cp ?? 0) / 100
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`
}

/** Share of the eval bar for White, 0..1 (a smooth curve so small edges still show). */
export function whiteShare(line: Pick<EngineLine, 'cp' | 'mate'>): number {
  if (line.mate != null) return line.mate > 0 ? 1 : 0
  return 1 / (1 + Math.exp(-(line.cp ?? 0) / 250))
}

/** Convert a UCI line to SAN from a position, stopping at the first move that doesn't parse. */
export function pvToSan(fen: string, pv: string[], max = 10): string[] {
  const chess = new Chess(fen)
  const out: string[] = []
  for (const uci of pv.slice(0, max)) {
    try {
      out.push(chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san)
    } catch {
      break
    }
  }
  return out
}

export const ENGINE_LINES = 3
const MAX_DEPTH = 22

/**
 * Stockfish in a Web Worker. Only one search runs at a time: asking for a new
 * position stops the current search, waits for the engine to confirm, then
 * starts the new one, so stale lines never leak into the new position.
 */
export class Engine {
  private worker: Worker
  private ready: Promise<void>
  private searching = false
  private pending: { fen: string; onUpdate: (lines: EngineLine[]) => void } | null = null
  private current: { fen: string; onUpdate: (lines: EngineLine[]) => void; lines: EngineLine[] } | null = null

  constructor(onError?: (message: string) => void, url = `${import.meta.env.BASE_URL}engine/stockfish.js`) {
    this.worker = new Worker(url)
    this.worker.onerror = (e) => onError?.(e.message || 'The engine failed to load.')
    let resolveReady!: () => void
    this.ready = new Promise((r) => (resolveReady = r))
    this.worker.onmessage = (e: MessageEvent<string>) => {
      const line = String(e.data)
      if (line === 'readyok') resolveReady()
      else if (line.startsWith('bestmove')) this.onBestMove()
      else if (line.startsWith('info ') && this.current) this.onInfo(line)
    }
    this.send('uci')
    this.send(`setoption name MultiPV value ${ENGINE_LINES}`)
    this.send('isready')
  }

  private send(cmd: string) {
    this.worker.postMessage(cmd)
  }

  private onInfo(line: string) {
    const cur = this.current!
    const info = parseInfo(line, cur.fen)
    if (!info) return
    const lines = cur.lines.filter((l) => l.multipv !== info.multipv && l.depth >= info.depth - 1)
    lines.push(info)
    lines.sort((a, b) => a.multipv - b.multipv)
    cur.lines = lines
    cur.onUpdate(lines)
  }

  private onBestMove() {
    this.searching = false
    if (this.pending) {
      const next = this.pending
      this.pending = null
      this.start(next.fen, next.onUpdate)
    }
  }

  private start(fen: string, onUpdate: (lines: EngineLine[]) => void) {
    this.current = { fen, onUpdate, lines: [] }
    this.searching = true
    this.send(`position fen ${fen}`)
    this.send(`go depth ${MAX_DEPTH}`)
  }

  /** Analyze a position (full FEN). `onUpdate` gets the best lines as the search deepens. */
  async analyze(fen: string, onUpdate: (lines: EngineLine[]) => void) {
    await this.ready
    if (this.searching) {
      this.pending = { fen, onUpdate }
      this.current = null // ignore the old search's remaining output
      this.send('stop')
    } else {
      this.start(fen, onUpdate)
    }
  }

  stop() {
    this.pending = null
    this.current = null
    if (this.searching) this.send('stop')
  }

  terminate() {
    this.worker.terminate()
  }
}
