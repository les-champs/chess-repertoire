import { moveNumberLabel, playMove, START_FEN } from '../lib/chess'
import { movesFrom, type EdgeIndex } from '../lib/tree'

interface Props {
  idx: EdgeIndex
  /** SAN moves leading to the currently shown position. */
  currentPath: string[]
  onSelect: (path: string[]) => void
  /** Delete the current (last played) move; shown as an ✕ on its row. */
  onDelete?: () => void
}

/**
 * The current line only: the moves played so far (click one to go back to
 * it), then the repertoire moves that can come next from here.
 */
export function MoveTree({ idx, currentPath, onSelect, onDelete }: Props) {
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
      <button
        className={`tree-move tree-start${ply === 0 ? ' current' : ''}`}
        onClick={() => onSelect([])}
        title="Back to the starting position"
      >
        Start
      </button>
      {currentPath.length > 0 && (
        <div className="tree-rows">
          {Array.from({ length: Math.ceil(currentPath.length / 2) }, (_, row) => (
            <div className="tree-row" key={row}>
              <span className="num">{row + 1}.</span>
              {[row * 2, row * 2 + 1].map((i) =>
                i < currentPath.length ? (
                  <button
                    key={i}
                    className={`tree-move on-line${i === ply - 1 ? ' current' : ''}`}
                    onClick={() => onSelect(currentPath.slice(0, i + 1))}
                  >
                    {currentPath[i]}
                    {marks[i]}
                  </button>
                ) : (
                  <span key={i} />
                ),
              )}
              {onDelete && row === Math.floor((ply - 1) / 2) && (
                <button className="icon danger tree-delete" onClick={onDelete} title={`Delete ${currentPath[ply - 1]} and every move after it`}>
                  ✕
                </button>
              )}
            </div>
          ))}
        </div>
      )}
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
