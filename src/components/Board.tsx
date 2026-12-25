import { useMemo, useState, type CSSProperties } from 'react'
import { Chessboard, type Arrow, type PieceRenderObject } from 'react-chessboard'
import { legalTargets, type Color } from '../lib/chess'
import { BOARD_DARK, BOARD_LIGHT, PIECE_CODES, PIECE_SET, pieceUrl } from '../lib/boardTheme'

const pieces: PieceRenderObject = Object.fromEntries(
  PIECE_CODES.map((code) => [
    code,
    () => <img src={pieceUrl(PIECE_SET, code)} alt="" draggable={false} style={{ width: '100%', height: '100%', display: 'block' }} />,
  ]),
)

/** A ✓ or ✗ drawn in the corner of a square. */
export interface Badge {
  square: string
  kind: 'right' | 'wrong'
}

interface Props {
  fen: string
  orientation: Color
  /** Called when the user drags or clicks a move. Return true to accept it. */
  onMove?: (from: string, to: string) => boolean
  arrows?: Arrow[]
  lastMove?: { from: string; to: string } | null
  disabled?: boolean
  badges?: Badge[]
  /** Squares outlined as a hint (the piece to move). */
  hints?: string[]
  /** A coloured glow around the board after a right or wrong move. */
  glow?: 'right' | 'wrong' | null
}

export function Board({ fen, orientation, onMove, arrows = [], lastMove, disabled, badges = [], hints = [], glow }: Props) {
  // Selection is tied to the position it was made in, so it clears itself when the position changes.
  const [selection, setSelection] = useState<{ fen: string; square: string } | null>(null)
  const selected = selection?.fen === fen ? selection.square : null
  const turn = fen.split(' ')[1] // 'w' | 'b'
  const targets = useMemo(() => (selected ? legalTargets(fen, selected) : []), [fen, selected])

  const attempt = (from: string, to: string) => {
    setSelection(null)
    return onMove?.(from, to) ?? false
  }

  const squareStyles: Record<string, CSSProperties> = {}
  if (lastMove) {
    squareStyles[lastMove.from] = { background: 'rgba(255, 214, 79, 0.42)' }
    squareStyles[lastMove.to] = { background: 'rgba(255, 214, 79, 0.55)' }
  }
  for (const sq of hints) squareStyles[sq] = { boxShadow: 'inset 0 0 0 4px rgba(255,255,255,.95)', background: 'rgba(255,255,255,.2)' }
  for (const b of badges) if (b.kind === 'wrong') squareStyles[b.square] = { background: 'rgba(229, 72, 77, 0.5)' }
  if (selected) squareStyles[selected] = { background: 'rgba(80, 160, 255, 0.5)' }
  for (const sq of targets) {
    squareStyles[sq] = {
      ...squareStyles[sq],
      backgroundImage: 'radial-gradient(circle, rgba(0,0,0,0.22) 22%, transparent 24%)',
    }
  }

  return (
    <div className={`board${glow ? ` glow-${glow}` : ''}`}>
      <Chessboard
        options={{
          id: 'main-board',
          position: fen,
          boardOrientation: orientation,
          arrows,
          squareStyles,
          allowDrawingArrows: true,
          allowDragging: !disabled,
          animationDurationInMs: 200,
          pieces,
          darkSquareStyle: { backgroundColor: BOARD_DARK },
          lightSquareStyle: { backgroundColor: BOARD_LIGHT },
          // Coordinates in the opposite square colour, so they stay readable.
          darkSquareNotationStyle: { color: BOARD_LIGHT, fontWeight: 600 },
          lightSquareNotationStyle: { color: BOARD_DARK, fontWeight: 600 },
          squareRenderer: badges.length
            ? ({ square, children }) => {
                const b = badges.find((x) => x.square === square)
                return (
                  // Drawing squares yourself drops squareStyles, so they're put back here.
                  <div style={{ ...squareStyles[square], position: 'relative', width: '100%', height: '100%' }}>
                    {children}
                    {b && <span className={`square-badge ${b.kind}`}>{b.kind === 'right' ? '✓' : '✗'}</span>}
                  </div>
                )
              }
            : undefined,
          canDragPiece: ({ piece }) => !disabled && piece.pieceType[0] === turn,
          onPieceDrop: ({ sourceSquare, targetSquare }) =>
            !disabled && !!targetSquare && targetSquare !== sourceSquare && attempt(sourceSquare, targetSquare),
          onSquareClick: ({ square, piece }) => {
            if (disabled) return
            if (selected && targets.includes(square)) {
              attempt(selected, square)
              return
            }
            const ownPiece = piece?.pieceType[0] === turn
            setSelection(ownPiece && selected !== square ? { fen, square } : null)
          },
        }}
      />
    </div>
  )
}
