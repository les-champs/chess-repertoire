import { useState } from 'react'
import { arrowColorFor } from '../lib/arrows'
import { getToken, setToken, type ExplorerError } from '../lib/explorer'
import { runName } from '../lib/lines'
import { shortCount, shortShare, type MoveRow } from '../lib/table'
import type { MoveEdge } from '../lib/tree'

const TOKEN_PAGE = 'https://lichess.org/account/oauth/token/create?description=Opening+repertoire+explorer'

interface Props {
  rows: MoveRow[]
  /** Your moves here, main line first. */
  prepared: MoveEdge[]
  ply: number
  /** The games shown are still those of the position before. */
  stale: boolean
  /** What to say when there is nothing to list. */
  empty: string
  onPlay: (san: string) => void
}

/** Every move worth knowing here: how often it's played, how it ends, how it scores, and whether you have it. */
export function MovesTable({ rows, prepared, ply, stale, empty, onPlay }: Props) {
  if (!rows.length) return <div className="lcd table"><div className="say">{empty}</div></div>
  return (
    <div className={`lcd table${stale ? ' stale' : ''}`}>
      {rows.map((r) => {
        const color = r.edge && arrowColorFor(r.edge, prepared[0] === r.edge)
        const tip = [r.gap ? 'Nothing prepared' : '', r.after.length ? runName(ply, [r.san, ...r.after], 9) : ''].filter(Boolean).join(' · ')
        return (
          <button key={r.san} className="tr" disabled={stale} onClick={() => onPlay(r.san)} title={tip || undefined}>
            <span className={`dot${r.gap ? ' open' : ''}`} style={{ background: color || undefined }} />
            <span className="s">{r.san}{r.edge?.mark}</span>
            <span>{r.games ? shortShare(r.share) : ''}</span>
            <span className="wdl">
              {r.games > 0 && (
                <>
                  <i className="w" style={{ flexGrow: r.white }} />
                  <i className="d" style={{ flexGrow: r.draws }} />
                  <i className="b" style={{ flexGrow: r.black }} />
                </>
              )}
            </span>
            <span className="q">{r.games ? shortCount(r.games) : ''}</span>
            <span className={r.best ? 'best' : 'q'}>{r.score}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Lichess games need a free token of your own: this takes the table's place until there is one. */
export function TokenSetup({ error, onSaved }: { error: ExplorerError; onSaved: () => void }) {
  const [text, setText] = useState('')
  const save = () => {
    if (!text.trim()) return
    setToken(text)
    onSaved()
  }
  return (
    <div className="lcd table token">
      <p>{getToken() ? error.message : 'Lichess games need a free token from your account. It stays in this browser.'}</p>
      <p><a href={TOKEN_PAGE} target="_blank" rel="noreferrer">Make one on Lichess</a> with every box unticked, and paste it here.</p>
      <div className="bar">
        <input type="password" value={text} onChange={(e) => setText(e.target.value)} placeholder="lip_…" aria-label="Lichess token" onKeyDown={(e) => e.key === 'Enter' && save()} />
        <button className="key" onClick={save} disabled={!text.trim()}>Save</button>
      </div>
    </div>
  )
}
