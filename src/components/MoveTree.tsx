import { moveNumberLabel, playMove, START_FEN } from '../lib/chess'
import { movesFrom, type EdgeIndex } from '../lib/tree'

interface Props {
  idx: EdgeIndex
  /** SAN moves leading to the currently shown position. */
  currentPath: string[]
  onSelect: (path: string[]) => void
}

/**
 * The current line only: the moves played so far (click one to go back to
 * it), then the repertoire moves that can come next from here.
 */
export function MoveTree({ idx, currentPath, onSelect }: Props) {
  // Walk the line to its end position, to find the moves that can come next.
  // Also note each played move's mark (?!, ?, ??) to show beside it.
  let fen = START_FEN
  const marks: (string | undefined)[] = []
  for (const san of currentPath) {
    marks.push(movesFrom(idx, fen).find((e) => e.san === san)?.mark)
    const p = playMove(fen, san)
    if (!p) break
    fen = p.fen
  }
  const next = movesFrom(idx, fen)
  const ply = currentPath.length

  if (ply === 0 && next.length === 0) {
    return <p className="muted">No moves yet. Play a move on the board to start.</p>
  }

  return (
    <div className="move-tree">
      <div className="tree-line">
        <button
          className={`tree-move${ply === 0 ? ' current' : ''}`}
          onClick={() => onSelect([])}
          title="Back to the starting position"
        >
          Start
        </button>
        {currentPath.map((san, i) => {
          const isCurrent = i === ply - 1
          return (
            <button
              key={i}
              className={`tree-move on-line${isCurrent ? ' current' : ''}`}
              onClick={() => onSelect(currentPath.slice(0, i + 1))}
            >
              <span className="num">{moveNumberLabel(i, i === 0)}</span>
              {san}
              {marks[i]}
            </button>
          )
        })}
      </div>
      {next.length === 0 ? (
        <p className="muted small">End of the line.</p>
      ) : (
        <div className="tree-next">
          <span className="muted small">Next:</span>
          {next.map((edge) => (
            <button
              key={edge.id ?? edge.san}
              className="tree-move"
              onClick={() => onSelect([...currentPath, edge.san])}
              title={edge.comment}
            >
              <span className="num">{moveNumberLabel(ply, true)}</span>
              {edge.san}
              {edge.mark}
              {edge.comment && <span className="has-comment">•</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
