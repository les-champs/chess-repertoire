import { memo, useEffect, useRef } from 'react'
import type { PlayedMove } from '../lib/chess'
import { isTried, moveName, moveNumber, type Cell, type Line } from '../lib/lines'
import type { MoveEdge } from '../lib/tree'
import { NameField, NoteField } from './Fields'

interface MoveProps {
  cell: Cell
  /** Show Black's move number too: it starts the line. */
  first: boolean
  state: '' | 'cur' | 'end'
  onGo: (path: string[]) => void
}

function Move({ cell: { path, edge }, first, state, onGo }: MoveProps) {
  const ply = path.length - 1
  const tried = isTried(edge)
  return (
    <button
      className={`mv${tried ? ' tried' : ''}${state === 'cur' ? ' cur' : ''}${state ? ' end' : ''}${edge.comment ? ' noted' : ''}`}
      onClick={() => onGo(path)}
      aria-current={state === 'cur' || undefined}
      aria-label={moveName(ply, edge.san)}
    >
      {(first || ply % 2 === 0) && <span className="n">{moveNumber(ply)}</span>}
      {edge.san}
      {edge.mark}
    </button>
  )
}

interface RowProps {
  line: Line
  /** The move on the board, when it is in this line. */
  current: MoveEdge | null
  naming: boolean
  noting: boolean
  onGo: (path: string[]) => void
  onName: (cell: Cell, name: string) => void
  onNamed: () => void
}

const Row = memo(function Row({ line, current, naming, noting, onGo, onName, onNamed }: RowProps) {
  const start = line.cells[0]
  return (
    <div className={`ln${current ? ' on' : ''}`}>
      {isTried(start.edge) ? (
        <span />
      ) : (
        <NameField className="ln-name" value={line.name} label="Line name" placeholder="Name" focused={naming} onSave={(name) => onName(start, name)} onLeave={onNamed} />
      )}
      <div className="mvs">
        {line.cells.map((c, i) => (
          <Move key={c.edge.id} cell={c} first={i === 0} state={current?.id !== c.edge.id ? '' : isTried(c.edge) ? 'end' : 'cur'} onGo={onGo} />
        ))}
        {line.joins && <span className="joins" title="Goes on in another line">→</span>}
      </div>
      {current && !isTried(current) && <NoteField key={current.id} edge={current} focused={noting} />}
    </div>
  )
})

interface Props {
  /** The moves up to where the opening starts. */
  way: Cell[]
  lines: Line[]
  current: MoveEdge | null
  /** The move whose line is being named. */
  naming: number | null
  noting: boolean
  onGo: (path: string[]) => void
  onName: (cell: Cell, name: string) => void
  onNamed: () => void
}

/** The opening, written out: how it starts, then every line in it. */
export function Sheet({ way, lines, current, naming, noting, onGo, onName, onNamed }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const id = current?.id
  useEffect(() => {
    box.current?.querySelector('.mv.end')?.scrollIntoView({ block: 'nearest' })
  }, [id])
  const onWay = way.some((c) => c.edge.id === id)
  return (
    <div className="lcd sheet" ref={box}>
      {way.length > 0 && (
        <div className={`way${lines.length ? '' : ' alone'}`}>
          <div className="mvs">
            {way.map((c, i) => (
              <Move key={c.edge.id} cell={c} first={i === 0} state={id !== c.edge.id ? '' : isTried(c.edge) ? 'end' : 'cur'} onGo={onGo} />
            ))}
          </div>
          {onWay && current && !isTried(current) && <NoteField key={current.id} edge={current} focused={noting} />}
        </div>
      )}
      {lines.map((l) => {
        const here = l.cells.some((c) => c.edge.id === id) ? current : null
        const start = l.cells[0].edge.id!
        return <Row key={start} line={l} current={here} naming={naming === start} noting={noting && !!here} onGo={onGo} onName={onName} onNamed={onNamed} />
      })}
    </div>
  )
}

/** The sheet while training: only what has been played, and a question mark. */
export function TrainSheet({ line, setup, asking }: { line: PlayedMove[]; setup: number; asking: boolean }) {
  const move = (san: string, i: number, first: boolean, cls = '') => (
    <span className={`mv${cls}`} key={i}>
      {(first || i % 2 === 0) && <span className="n">{moveNumber(i)}</span>}
      {san}
    </span>
  )
  const own = line.slice(setup)
  return (
    <div className="lcd sheet">
      {setup > 0 && <div className="way"><div className="mvs">{line.slice(0, setup).map((m, i) => move(m.san, i, i === 0))}</div></div>}
      <div className="mvs">
        {own.map((m, i) => move(m.san, setup + i, i === 0))}
        {asking && move('?', line.length, !own.length, ' cur end')}
      </div>
    </div>
  )
}
