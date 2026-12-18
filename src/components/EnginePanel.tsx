import { moveNumberLabel } from '../lib/chess'
import { ENGINE_LINES, formatScore, pvToSan, type EngineLine } from '../lib/engine'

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
  if (error) return <p className="lens-body muted">Couldn't start the engine: {error}</p>
  if (gameOver) return <p className="lens-body muted">The game is over in this position.</p>
  return (
    <div className="lens-body">
      <p className="lens-meta">Stockfish{best ? ` · depth ${best.depth}` : ' · thinking…'}</p>
      <div className="erows">
        {Array.from({ length: ENGINE_LINES }, (_, i) => {
          const line = lines[i]
          const sans = line ? pvToSan(fen, line.pv, 8) : []
          if (!line || !sans.length) {
            // Same shape as a result, so the column keeps its height while the engine starts.
            return (
              <div className="erow placeholder" key={i}>
                <span className="score">…</span>
                <span className="emove">…</span>
              </div>
            )
          }
          const first = sans[0]
          const known = inRepertoire.has(first)
          return (
            <div className="erow" key={line.multipv}>
              <span className="score">{formatScore(line)}</span>
              <button
                className={`emove${known ? ' known' : ''}`}
                onClick={() => onPlay(first)}
                title={known ? `${first} is in your repertoire: go there` : `Add ${first} to your repertoire`}
              >
                {known ? '✓' : '+'} {first}
              </button>
              <span className="pv">
                {sans.slice(1).map((san, j) => (
                  <span key={j}>
                    {moveNumberLabel(ply + 1 + j, false)}
                    {san}{' '}
                  </span>
                ))}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
