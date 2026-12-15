import { useEffect, useRef, useState } from 'react'
import { BOARD_THEMES, boardImageUrl, PIECE_SETS, pieceUrl, setBoardLook, useBoardLook } from '../lib/boardTheme'

/** A "Board style" button in the top bar that opens a panel for choosing board colours and pieces. */
export function BoardStylePicker() {
  const [open, setOpen] = useState(false)
  const look = useBoardLook()
  const ref = useRef<HTMLDivElement>(null)

  // Close when clicking elsewhere or pressing Escape.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="style-picker" ref={ref}>
      <button onClick={() => setOpen(!open)} aria-expanded={open}>
        Board style
      </button>
      {open && (
        <div className="style-popover panel">
          <h3>Board</h3>
          <div className="swatch-grid">
            {BOARD_THEMES.map((t) => (
              <button
                key={t.id}
                className={`swatch${look.board === t.id ? ' active' : ''}`}
                onClick={() => setBoardLook({ board: t.id })}
                title={t.name}
              >
                <span
                  className="swatch-board"
                  style={
                    t.image
                      ? { backgroundImage: `url(${boardImageUrl(t.image)})`, backgroundSize: '400% 400%' }
                      : { background: `conic-gradient(${t.dark} 0 25%, ${t.light} 0 50%, ${t.dark} 0 75%, ${t.light} 0)` }
                  }
                />
                <span className="swatch-name">{t.name}</span>
              </button>
            ))}
          </div>
          <h3>Pieces</h3>
          <div className="swatch-grid">
            {PIECE_SETS.map((p) => (
              <button
                key={p.id}
                className={`swatch${look.pieces === p.id ? ' active' : ''}`}
                onClick={() => setBoardLook({ pieces: p.id })}
                title={p.name}
              >
                <span className="swatch-pieces">
                  {p.id === 'default' ? (
                    <span className="swatch-glyphs">♘♞</span>
                  ) : (
                    <>
                      <img src={pieceUrl(p.id, 'wN')} alt="" />
                      <img src={pieceUrl(p.id, 'bN')} alt="" />
                    </>
                  )}
                </span>
                <span className="swatch-name">{p.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
