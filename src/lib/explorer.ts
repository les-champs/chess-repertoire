/**
 * Lichess opening explorer (https://explorer.lichess.ovh).
 * - masters: games between strong players; no account needed.
 * - lichess: games played on Lichess; needs a free personal API token
 *   (created on Lichess, no permissions needed), stored only in this browser.
 */
export type ExplorerSource = 'masters' | 'lichess'

export interface ExplorerMove {
  uci: string
  san: string
  white: number
  draws: number
  black: number
  averageRating?: number
}

export interface ExplorerResult {
  white: number
  draws: number
  black: number
  moves: ExplorerMove[]
  opening: { eco: string; name: string } | null
}

export class ExplorerError extends Error {
  readonly kind: 'auth' | 'rate-limit' | 'network'
  constructor(message: string, kind: ExplorerError['kind']) {
    super(message)
    this.kind = kind
  }
}

const BASE = 'https://explorer.lichess.ovh'
const TOKEN_KEY = 'lichess-token'

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}
export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token.trim())
  else localStorage.removeItem(TOKEN_KEY)
}

export function explorerUrl(source: ExplorerSource, fen: string): string {
  const params = new URLSearchParams({ fen, moves: '12', topGames: '0', recentGames: '0' })
  return `${BASE}/${source}?${params}`
}

export function totalGames(r: Pick<ExplorerResult, 'white' | 'draws' | 'black'>): number {
  return r.white + r.draws + r.black
}

const cache = new Map<string, ExplorerResult>()
let queue: Promise<unknown> = Promise.resolve()
let rateLimitedUntil = 0

/** For tests. */
export function clearExplorerCache() {
  cache.clear()
  rateLimitedUntil = 0
}

/**
 * Fetch stats for a position. Results are cached, and requests are sent one
 * at a time as Lichess asks; after a 429 nothing is sent for a minute.
 */
export function fetchExplorer(
  source: ExplorerSource,
  fen: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<ExplorerResult> {
  const key = `${source}|${fen}`
  const hit = cache.get(key)
  if (hit) return Promise.resolve(hit)

  const run = async (): Promise<ExplorerResult> => {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const again = cache.get(key) // another request may have filled it while we queued
    if (again) return again
    if (Date.now() < rateLimitedUntil) {
      throw new ExplorerError('Lichess asked us to slow down. Try again in a minute.', 'rate-limit')
    }
    const headers: Record<string, string> = {}
    if (source === 'lichess') {
      const token = getToken()
      if (!token) throw new ExplorerError('The Lichess database needs a personal API token.', 'auth')
      headers.Authorization = `Bearer ${token}`
    }
    let res: Response
    try {
      res = await fetchImpl(explorerUrl(source, fen), { headers, signal })
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e
      throw new ExplorerError("Couldn't reach Lichess. Check your internet connection.", 'network')
    }
    if (res.status === 429) {
      rateLimitedUntil = Date.now() + 60_000
      throw new ExplorerError('Lichess asked us to slow down. Try again in a minute.', 'rate-limit')
    }
    if (res.status === 401 || res.status === 403) {
      throw new ExplorerError('Lichess rejected the API token. Check it or create a new one.', 'auth')
    }
    if (!res.ok) throw new ExplorerError(`Lichess explorer error (${res.status}).`, 'network')
    const data = (await res.json()) as ExplorerResult
    const result: ExplorerResult = {
      white: data.white,
      draws: data.draws,
      black: data.black,
      opening: data.opening ?? null,
      moves: data.moves.map((m) => ({
        uci: m.uci,
        san: m.san,
        white: m.white,
        draws: m.draws,
        black: m.black,
        averageRating: m.averageRating,
      })),
    }
    cache.set(key, result)
    return result
  }

  const p = queue.then(run, run)
  queue = p.catch(() => undefined)
  return p
}

/** Opening name from explorer results, split into family and variation. */
export function openingTitle(data?: ExplorerResult): { eco: string; family: string; variation?: string } | null {
  if (!data?.opening) return null
  const [family, variation] = data.opening.name.split(/:\s*/, 2)
  return { eco: data.opening.eco, family, variation }
}
