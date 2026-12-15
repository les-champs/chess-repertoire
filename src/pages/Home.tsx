import { useMemo, useRef, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Color } from '../lib/chess'
import { createRepertoire, db, deleteRepertoire, exportAll, importAll, renameRepertoire } from '../lib/db'
import { reviewStatus, type ReviewStatus } from '../lib/review'
import { formatDue } from '../lib/srs'
import type { MoveEdge } from '../lib/tree'
import { useNow } from '../lib/useNow'

export function Home() {
  const repertoires = useLiveQuery(() => db.repertoires.orderBy('name').toArray(), [])
  const data = useLiveQuery(
    () => Promise.all([db.repertoires.toArray(), db.moves.toArray(), db.cards.toArray()]),
    [],
  )
  const now = useNow()
  const summaries = useMemo(() => {
    if (!data) return undefined
    const [reps, moves, cards] = data
    const out = new Map<number, { moves: number; status: ReviewStatus }>()
    for (const r of reps) {
      const edges: MoveEdge[] = moves.filter((m) => m.repertoireId === r.id)
      const cardMap = new Map(cards.filter((c) => c.repertoireId === r.id).map((c) => [c.fen, c]))
      out.set(r.id!, { moves: edges.length, status: reviewStatus(edges, cardMap, r.color, now) })
    }
    return out
  }, [data, now])

  const [name, setName] = useState('')
  const [color, setColor] = useState<Color>('white')
  const [message, setMessage] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const create = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    const id = await createRepertoire(name, color)
    setName('')
    location.hash = `#/build/${id}`
  }

  const download = async () => {
    const data = await exportAll()
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `chess-repertoire-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const restore = async (file: File) => {
    if (!confirm('Importing replaces ALL repertoires currently in this browser with the backup. Continue?')) return
    try {
      await importAll(JSON.parse(await file.text()))
      setMessage('Backup restored.')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not read that file.')
    }
  }

  return (
    <div className="home">
      <section className="panel">
        <h2>Your repertoires</h2>
        {repertoires?.length === 0 && <p className="muted">None yet. Create your first one below.</p>}
        <ul className="rep-list">
          {repertoires?.map((r) => {
            const summary = summaries?.get(r.id!)
            const st = summary?.status
            return (
            <li key={r.id}>
              <span className={`color-dot ${r.color}`} title={`Playing ${r.color}`} />
              <div className="rep-info">
                <strong>{r.name}</strong>
                <span className="muted">
                  {r.color === 'white' ? 'White' : 'Black'} · {summary?.moves ?? 0} moves
                  {st && st.learned + st.new > 0 && (
                    <>
                      {' · '}
                      {st.due > 0 && <span className="due-count">{st.due} due</span>}
                      {st.due > 0 && st.new > 0 && ', '}
                      {st.new > 0 && `${st.new} new`}
                      {st.due === 0 && st.new === 0 && (st.nextDue ? `next review ${formatDue(st.nextDue)}` : 'all learned')}
                    </>
                  )}
                </span>
              </div>
              <a className="button" href={`#/build/${r.id}`}>Build</a>
              <a className="button" href={`#/drill/${r.id}`}>Practice</a>
              <a className={`button${st && st.due + st.new > 0 ? ' primary' : ''}`} href={`#/review/${r.id}`}>
                Review{st && st.due > 0 ? ` (${st.due})` : ''}
              </a>
              <button
                className="icon"
                title="Rename"
                onClick={() => {
                  const n = prompt('New name', r.name)
                  if (n?.trim()) void renameRepertoire(r.id!, n)
                }}
              >
                ✎
              </button>
              <button
                className="icon danger"
                title="Delete"
                onClick={() => confirm(`Delete "${r.name}" and all its moves?`) && deleteRepertoire(r.id!)}
              >
                ✕
              </button>
            </li>
            )
          })}
        </ul>
      </section>

      <section className="panel">
        <h2>New repertoire</h2>
        <form className="create-form" onSubmit={create}>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Black vs 1.e4: Caro-Kann"
            aria-label="Repertoire name"
          />
          <div className="segmented" role="radiogroup" aria-label="Your color">
            {(['white', 'black'] as const).map((c) => (
              <label key={c} className={color === c ? 'active' : ''}>
                <input type="radio" name="color" checked={color === c} onChange={() => setColor(c)} />
                {c === 'white' ? 'I play White' : 'I play Black'}
              </label>
            ))}
          </div>
          <button className="primary" type="submit" disabled={!name.trim()}>Create</button>
        </form>
      </section>

      <section className="panel">
        <h2>Backup</h2>
        <p className="muted">
          Everything is saved in this browser only. Export a backup now and then so clearing browser data can't
          wipe your work.
        </p>
        <div className="row">
          <button onClick={download}>Export backup</button>
          <button onClick={() => fileInput.current?.click()}>Import backup…</button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void restore(f)
              e.target.value = ''
            }}
          />
        </div>
        {message && <p className="hint">{message}</p>}
      </section>
    </div>
  )
}
