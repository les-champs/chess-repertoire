import type { ReactNode } from 'react'
import { moveNumberLabel, normalizeFen, START_FEN } from '../lib/chess'
import type { EdgeIndex, MoveEdge } from '../lib/tree'

interface Props {
  idx: EdgeIndex
  /** SAN moves leading to the currently shown position. */
  currentPath: string[]
  onSelect: (path: string[]) => void
}

/**
 * The whole repertoire as an outline: a line continues inline while there is
 * only one move, and splits into indented branches where there are several.
 * A position already shown elsewhere (a transposition) is marked, not repeated.
 */
export function MoveTree({ idx, currentPath, onSelect }: Props) {
  const shown = new Set<string>([normalizeFen(START_FEN)])
  const currentKey = currentPath.join(' ')

  function moveButton(edge: MoveEdge, path: string[], ply: number, startOfLine: boolean): ReactNode {
    const key = path.join(' ')
    const isCurrent = key === currentKey
    const onCurrentLine = isCurrent || currentKey.startsWith(key + ' ')
    return (
      <button
        key={edge.id ?? path.join(' ')}
        className={`tree-move${isCurrent ? ' current' : ''}${onCurrentLine ? ' on-line' : ''}`}
        onClick={() => onSelect(path)}
        title={edge.comment}
      >
        <span className="num">{moveNumberLabel(ply, startOfLine)}</span>
        {edge.san}
        {edge.comment && <span className="has-comment">•</span>}
      </button>
    )
  }

  function renderLine(fen: string, path: string[], ply: number, startOfLine: boolean): ReactNode[] {
    const out: ReactNode[] = []
    let children = idx.get(fen) ?? []
    // Follow single-move stretches inline.
    while (children.length === 1) {
      const edge = children[0]
      path = [...path, edge.san]
      out.push(moveButton(edge, path, ply, startOfLine))
      startOfLine = false
      ply++
      if (shown.has(edge.toFen)) {
        if ((idx.get(edge.toFen) ?? []).length) out.push(<span key={`t-${path.join(' ')}`} className="transposes">(transposes)</span>)
        return out
      }
      shown.add(edge.toFen)
      children = idx.get(edge.toFen) ?? []
    }
    if (children.length > 1) {
      out.push(
        <ul key={`b-${path.join(' ')}`} className="tree-branches">
          {children.map((edge) => {
            const branchPath = [...path, edge.san]
            const seen = shown.has(edge.toFen)
            shown.add(edge.toFen)
            return (
              <li key={edge.id}>
                {moveButton(edge, branchPath, ply, true)}
                {seen
                  ? (idx.get(edge.toFen) ?? []).length > 0 && <span className="transposes">(transposes)</span>
                  : renderLine(edge.toFen, branchPath, ply + 1, false)}
              </li>
            )
          })}
        </ul>,
      )
    }
    return out
  }

  const content = renderLine(normalizeFen(START_FEN), [], 0, true)
  if (content.length === 0) return <p className="muted">No moves yet. Play a move on the board to start.</p>
  return <div className="move-tree">{content}</div>
}
