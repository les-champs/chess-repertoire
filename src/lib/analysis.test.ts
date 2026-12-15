import { beforeEach, describe, expect, it } from 'vitest'
import { formatScore, parseInfo, pvToSan, whiteShare } from './engine'
import { clearExplorerCache, explorerUrl, ExplorerError, fetchExplorer, setToken } from './explorer'
import { START_FEN } from './chess'

// Tests run in Node, which has no localStorage: use a small in-memory stand-in.
if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size
    },
  } as Storage
}

const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'

describe('engine output', () => {
  it('parses a scored line from White to move', () => {
    const line = parseInfo('info depth 18 seldepth 24 multipv 2 score cp 31 nodes 99 nps 5 pv d2d4 d7d5 c2c4', START_FEN)
    expect(line).toEqual({ depth: 18, multipv: 2, cp: 31, pv: ['d2d4', 'd7d5', 'c2c4'] })
  })

  it("flips scores to White's point of view when Black is to move", () => {
    expect(parseInfo('info depth 10 multipv 1 score cp 40 pv c7c6', AFTER_E4)!.cp).toBe(-40)
    expect(parseInfo('info depth 10 multipv 1 score mate 3 pv d8h4', AFTER_E4)!.mate).toBe(-3)
  })

  it('ignores bound scores and lines without a pv', () => {
    expect(parseInfo('info depth 10 multipv 1 score cp 40 lowerbound pv e2e4', START_FEN)).toBeNull()
    expect(parseInfo('info depth 10 currmove e2e4 currmovenumber 1', START_FEN)).toBeNull()
    expect(parseInfo('info string NNUE evaluation enabled', START_FEN)).toBeNull()
  })

  it('formats scores and the eval bar', () => {
    expect(formatScore({ cp: 34 })).toBe('+0.34')
    expect(formatScore({ cp: -120 })).toBe('-1.20')
    expect(formatScore({ mate: -2 })).toBe('#-2')
    expect(whiteShare({ cp: 0 })).toBeCloseTo(0.5)
    expect(whiteShare({ cp: 300 })).toBeGreaterThan(0.75)
    expect(whiteShare({ mate: 4 })).toBe(1)
  })

  it('turns a UCI line into SAN', () => {
    expect(pvToSan(START_FEN, ['e2e4', 'c7c6', 'd2d4', 'd7d5', 'zzzz', 'e4e5'])).toEqual(['e4', 'c6', 'd4', 'd5'])
  })
})

describe('explorer', () => {
  const body = {
    white: 10,
    draws: 5,
    black: 5,
    opening: { eco: 'B10', name: 'Caro-Kann Defense' },
    moves: [{ uci: 'd2d4', san: 'd4', white: 6, draws: 3, black: 2, averageRating: 2400, game: null }],
    topGames: [],
  }
  const ok = () => new Response(JSON.stringify(body), { status: 200 })

  beforeEach(() => {
    clearExplorerCache()
    localStorage.clear()
  })

  it('builds the request URL', () => {
    const url = explorerUrl('masters', START_FEN)
    expect(url.startsWith('https://explorer.lichess.ovh/masters?fen=rnbqkbnr%2F')).toBe(true)
    expect(url).toContain('topGames=0')
  })

  it('fetches once and then serves from cache', async () => {
    let calls = 0
    const fake = (async () => {
      calls++
      return ok()
    }) as typeof fetch
    const a = await fetchExplorer('masters', AFTER_E4, undefined, fake)
    const b = await fetchExplorer('masters', AFTER_E4, undefined, fake)
    expect(calls).toBe(1)
    expect(b).toBe(a)
    expect(a.opening?.name).toBe('Caro-Kann Defense')
    expect(a.moves[0]).toEqual({ uci: 'd2d4', san: 'd4', white: 6, draws: 3, black: 2, averageRating: 2400 })
  })

  it('needs a token for the Lichess database and sends it', async () => {
    const fake = (async (_url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>
      expect(headers.Authorization).toBe('Bearer abc')
      return ok()
    }) as unknown as typeof fetch
    await expect(fetchExplorer('lichess', AFTER_E4, undefined, fake)).rejects.toMatchObject({ kind: 'auth' })
    setToken('abc')
    await expect(fetchExplorer('lichess', AFTER_E4, undefined, fake)).resolves.toBeTruthy()
  })

  it('backs off for a minute after being rate limited', async () => {
    let calls = 0
    const limited = (async () => {
      calls++
      return new Response('', { status: 429 })
    }) as typeof fetch
    await expect(fetchExplorer('masters', START_FEN, undefined, limited)).rejects.toBeInstanceOf(ExplorerError)
    await expect(fetchExplorer('masters', AFTER_E4, undefined, limited)).rejects.toMatchObject({ kind: 'rate-limit' })
    expect(calls).toBe(1)
  })
})
