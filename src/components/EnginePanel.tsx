import { moveNumberLabel } from '../lib/chess'
import { ENGINE_LINES, formatScore, pvToSan, whiteShare, type EngineLine } from '../lib/engine'

interface Props {
  fen: string
  /** Ply number of the current position (0 = White's first move), for move numbers. */
  ply: number
  lines: EngineLine[]
  error: string | null
  /** Moves already in the repertoire here (SAN). */
  inRepertoire: Set<string>
  onPlay: (san: string) => void
  gameOver: boolean
}

export function EnginePanel({ fen, ply, lines, error, inRepertoire, onPlay, gameOver }: Props) {
  const best = lines[0]
  return (
    <div className="panel engine-panel">
      <div className="panel-header">
        <h3>Stockfish</h3>
        {best && <span className="muted small">depth {best.depth}</span>}
      </div>
      {error ? (
        <p className="feedback wrong">Couldn't start the engine: {error}</p>
      ) : gameOver ? (
        <p className="muted">The game is over in this position.</p>
      ) : !best ? (
        // Same shape as the results, so the panel keeps its height while the engine starts on a new position.
        <div className="engine-placeholder" aria-label="Thinking…">
          <div className="eval-row">
            <div className="eval-bar" />
            <span className="eval-label muted">…</span>
          </div>
          <ul className="engine-lines">
            {Array.from({ length: ENGINE_LINES }, (_, i) => (
              <li key={i}>
                <span className="score muted">…</span>
                <span className="chip small placeholder">Thinking…</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          <div className="eval-row" title={`Evaluation ${formatScore(best)} (+ is good for White)`}>
            <div className="eval-bar">
              <div className="eval-white" style={{ width: `${whiteShare(best) * 100}%` }} />
            </div>
            <span className="eval-label">{formatScore(best)}</span>
          </div>
          <ul className="engine-lines">
            {lines.slice(0, ENGINE_LINES).map((line) => {
              const sans = pvToSan(fen, line.pv, 8)
              if (!sans.length) return null
              const first = sans[0]
              const known = inRepertoire.has(first)
              return (
                <li key={line.multipv}>
                  <span className={`score ${(line.mate ?? line.cp ?? 0) >= 0 ? 'w' : 'b'}`}>{formatScore(line)}</span>
                  <button
                    className={`chip small${known ? ' known' : ''}`}
                    onClick={() => onPlay(first)}
                    title={known ? `${first} is in your repertoire: go there` : `Add ${first} to your repertoire`}
                  >
                    {known ? '✓' : '+'} {first}
                  </button>
                  <span className="pv">
                    {sans.slice(1).map((san, i) => (
                      <span key={i}>
                        <span className="num">{moveNumberLabel(ply + 1 + i, false)}</span>
                        {san}{' '}
                      </span>
                    ))}
                  </span>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}
