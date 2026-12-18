import { useState } from 'react'
import { getToken, setToken, totalGames, type ExplorerMove, type ExplorerSource } from '../lib/explorer'
import type { useExplorer } from '../lib/useExplorer'

interface Props {
  source: ExplorerSource
  onSourceChange: (s: ExplorerSource) => void
  state: ReturnType<typeof useExplorer>
  onRetry: () => void
  /** Moves already in the repertoire here (SAN). */
  inRepertoire: Set<string>
  /** The opponent moves here: popular moves you haven't prepared get flagged. */
  opponentToMove: boolean
  onPlay: (san: string) => void
}

const TOKEN_PAGE = 'https://lichess.org/account/oauth/token/create?description=Opening+repertoire+explorer'
/** A reply played in at least this share of games counts as one to prepare for. */
const GAP_SHARE = 0.05
const MAX_ROWS = 10

function pct(n: number, total: number) {
  return total ? Math.round((100 * n) / total) : 0
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 10_000) return `${Math.round(n / 1000)}k`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(n)
}

function ResultBar({ m }: { m: Pick<ExplorerMove, 'white' | 'draws' | 'black'> }) {
  const total = totalGames(m)
  const [w, d, b] = [pct(m.white, total), pct(m.draws, total), pct(m.black, total)]
  return (
    <span className="wdb" title={`White wins ${w}%, draws ${d}%, Black wins ${b}%`}>
      <i className="w" style={{ flexGrow: m.white }} />
      <i className="d" style={{ flexGrow: m.draws }} />
      <i className="b" style={{ flexGrow: m.black }} />
    </span>
  )
}

export function ExplorerPanel({ source, onSourceChange, state, onRetry, inRepertoire, opponentToMove, onPlay }: Props) {
  const [tokenInput, setTokenInput] = useState('')
  const [hasToken, setHasToken] = useState(() => !!getToken())
  // While loading, show the previous position's results dimmed instead of a short "Loading…" line.
  const shown = state.status === 'ok' ? state.data : state.status === 'loading' ? state.previous : undefined
  const stale = state.status !== 'ok'

  const saveToken = () => {
    if (!tokenInput.trim()) return
    setToken(tokenInput)
    setTokenInput('')
    setHasToken(true)
    onRetry()
  }

  const sourcePicker = (
    <div className="mini-seg" role="radiogroup" aria-label="Game database">
      {(['masters', 'lichess'] as const).map((s) => (
        <button key={s} role="radio" aria-checked={source === s} className={source === s ? 'on' : ''} onClick={() => onSourceChange(s)}>
          {s === 'masters' ? 'Masters' : 'Lichess'}
        </button>
      ))}
    </div>
  )

  if (state.status === 'error' && state.error.kind === 'auth') {
    return (
      <div className="lens-body">
        {sourcePicker}
        <div className="token-setup">
          <p>{hasToken ? state.error.message : 'The Lichess games database needs a free personal token. Masters works without one.'}</p>
          <ol>
            <li>
              <a href={TOKEN_PAGE} target="_blank" rel="noreferrer">Create a token on Lichess</a>. Leave every permission box unticked.
            </li>
            <li>Paste it here. It stays in this browser and is only sent to Lichess.</li>
          </ol>
          <div className="token-row">
            <input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="lip_…"
              aria-label="Lichess API token"
              onKeyDown={(e) => e.key === 'Enter' && saveToken()}
            />
            <button className="primary" onClick={saveToken} disabled={!tokenInput.trim()}>Save</button>
          </div>
        </div>
      </div>
    )
  }

  const total = shown ? totalGames(shown) : 0
  return (
    <div className="lens-body" aria-busy={state.status === 'loading'}>
      {sourcePicker}
      {state.status === 'error' ? (
        <p className="muted">
          {state.error.message} <button className="link" onClick={onRetry}>Retry</button>
        </p>
      ) : !shown ? (
        <p className="muted">Loading…</p>
      ) : shown.moves.length === 0 ? (
        <p className="muted">No {source === 'masters' ? 'master' : 'Lichess'} games reach this position.</p>
      ) : (
        <div className={`xrows${stale ? ' stale' : ''}`}>
          {shown.moves.slice(0, MAX_ROWS).map((m) => {
            const known = inRepertoire.has(m.san)
            const games = totalGames(m)
            const gap = opponentToMove && !known && total > 0 && games / total >= GAP_SHARE
            return (
              <button
                key={m.uci}
                className={`xrow${known ? ' known' : ''}${gap ? ' gap' : ''}`}
                disabled={stale}
                onClick={() => onPlay(m.san)}
                title={known ? `${m.san} is in your repertoire: go there` : `Add ${m.san} to your repertoire`}
              >
                <b>{known ? '✓ ' : ''}{m.san}</b>
                <span className="games">{formatCount(games)}</span>
                <ResultBar m={m} />
                <span className="share">{pct(games, total)}%</span>
                {gap && <span className="gap-tag">not prepared</span>}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
