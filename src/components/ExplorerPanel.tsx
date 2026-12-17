import { useState } from 'react'
import { getToken, setToken, totalGames, type ExplorerMove, type ExplorerSource } from '../lib/explorer'
import { useExplorer } from '../lib/useExplorer'

interface Props {
  fen: string
  source: ExplorerSource
  onSourceChange: (s: ExplorerSource) => void
  /** Moves already in the repertoire here (SAN). */
  inRepertoire: Set<string>
  onPlay: (san: string) => void
}

const TOKEN_PAGE = 'https://lichess.org/account/oauth/token/create?description=Opening+repertoire+explorer'

function pct(n: number, total: number) {
  return total ? Math.round((100 * n) / total) : 0
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 10_000) return `${Math.round(n / 1000)}k`
  return n.toLocaleString()
}

function ResultBar({ m }: { m: Pick<ExplorerMove, 'white' | 'draws' | 'black'> }) {
  const total = totalGames(m)
  const [w, d, b] = [pct(m.white, total), pct(m.draws, total), pct(m.black, total)]
  // Widths use the exact counts (flex-grow) so rounding never leaves a gap; labels use rounded %.
  return (
    <div className="result-bar" title={`White wins ${w}%, draws ${d}%, Black wins ${b}%`}>
      <span className="w" style={{ flexGrow: m.white }}>{w >= 12 ? `${w}%` : ''}</span>
      <span className="d" style={{ flexGrow: m.draws }}>{d >= 12 ? `${d}%` : ''}</span>
      <span className="b" style={{ flexGrow: m.black }}>{b >= 12 ? `${b}%` : ''}</span>
    </div>
  )
}

export function ExplorerPanel({ fen, source, onSourceChange, inRepertoire, onPlay }: Props) {
  const [retry, setRetry] = useState(0)
  const [tokenInput, setTokenInput] = useState('')
  const [hasToken, setHasToken] = useState(() => !!getToken())
  const state = useExplorer(source, fen, true, retry)
  // While loading, show the previous position's results dimmed instead of a short "Loading…" line.
  const shown = state.status === 'ok' ? state.data : state.status === 'loading' ? state.previous : undefined
  const stale = state.status !== 'ok'

  const saveToken = () => {
    if (!tokenInput.trim()) return
    setToken(tokenInput)
    setTokenInput('')
    setHasToken(true)
    setRetry((r) => r + 1)
  }

  return (
    <div className="panel explorer-panel" aria-busy={state.status === 'loading'}>
      <div className="panel-header">
        <h3>Opening explorer</h3>
        <div className="segmented small" role="radiogroup" aria-label="Game database">
          {(['masters', 'lichess'] as const).map((s) => (
            <label key={s} className={source === s ? 'active' : ''}>
              <input type="radio" name="explorer-source" checked={source === s} onChange={() => onSourceChange(s)} />
              {s === 'masters' ? 'Masters' : 'Lichess'}
            </label>
          ))}
        </div>
      </div>

      {(state.status === 'loading' || state.status === 'idle') && !shown ? (
        <p className="muted">Loading…</p>
      ) : state.status === 'error' ? (
        state.error.kind === 'auth' ? (
          <div className="token-setup">
            <p>
              {hasToken
                ? state.error.message
                : 'The Lichess games database needs a free personal API token. The Masters database works without one.'}
            </p>
            <ol>
              <li>
                <a href={TOKEN_PAGE} target="_blank" rel="noreferrer">Create a token on Lichess</a>. It doesn't need
                any permissions, so leave every box unticked.
              </li>
              <li>Paste it here. It's kept only in this browser and only sent to Lichess.</li>
            </ol>
            <div className="row">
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
        ) : (
          <div className="feedback wrong">
            {state.error.message}{' '}
            <button className="link" onClick={() => setRetry((r) => r + 1)}>Retry</button>
          </div>
        )
      ) : shown ? (
        <div className={`explorer-results${stale ? ' stale' : ''}`}>
          {shown.opening && (
            <p className="opening-name">
              <span className="eco">{shown.opening.eco}</span> {shown.opening.name}
            </p>
          )}
          {shown.moves.length === 0 ? (
            <p className="muted">No {source === 'masters' ? 'master' : 'Lichess'} games reach this position.</p>
          ) : (
            <table className="explorer-table">
              <thead>
                <tr>
                  <th>Move</th>
                  <th className="num-col">Games</th>
                  <th>White / Draw / Black</th>
                </tr>
              </thead>
              <tbody>
                {shown.moves.map((m) => {
                  const known = inRepertoire.has(m.san)
                  const games = totalGames(m)
                  return (
                    <tr
                      key={m.uci}
                      onClick={() => !stale && onPlay(m.san)}
                      onKeyDown={(e) => !stale && e.key === 'Enter' && onPlay(m.san)}
                      tabIndex={stale ? -1 : 0}
                      title={known ? `${m.san} is in your repertoire: go there` : `Add ${m.san} to your repertoire`}
                      className={known ? 'known' : ''}
                    >
                      <td className="move-col">
                        {known ? '✓ ' : ''}
                        {m.san}
                      </td>
                      <td className="num-col">
                        {formatCount(games)} <span className="muted">{pct(games, totalGames(shown))}%</span>
                      </td>
                      <td><ResultBar m={m} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
          {source === 'lichess' && hasToken && (
            <button
              className="link small muted"
              onClick={() => {
                setToken(null)
                setHasToken(false)
                setRetry((r) => r + 1)
              }}
            >
              Remove saved Lichess token
            </button>
          )}
        </div>
      ) : null}
    </div>
  )
}
