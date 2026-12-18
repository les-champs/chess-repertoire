import { useState, type FormEvent } from 'react'
import type { Color } from '../lib/chess'
import { createRepertoire, deleteRepertoire, renameRepertoire, restoreRepertoire, type Repertoire } from '../lib/db'
import { requestPersist } from '../lib/backup'
import { send } from '../lib/bus'
import { href, type Page } from '../lib/nav'
import { showToast } from '../lib/toast'
import type { Summary } from '../lib/useSummaries'
import { Icon } from './Icon'

interface Props {
  repertoires: Repertoire[]
  summaries?: Map<number, Summary>
  current?: Repertoire
  page: Page
  startWithNew?: boolean
  onDone: () => void
}

/** "3 due", "5 new" or nothing. */
function dueLabel(s?: Summary): string {
  if (!s) return ''
  if (s.status.due) return `${s.status.due} due`
  if (s.status.new) return `${s.status.new} new`
  return ''
}

/** Form for a new repertoire: a name and a side. Used in the switcher and on first visit. */
export function NewRepertoireForm({ onCreated, autoFocus, big }: { onCreated: (id: number) => void; autoFocus?: boolean; big?: boolean }) {
  const [name, setName] = useState('')
  const [color, setColor] = useState<Color>('white')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    const id = await createRepertoire(name, color)
    void requestPersist()
    onCreated(id)
  }
  return (
    <form className={`new-rep${big ? ' big' : ''}`} onSubmit={submit}>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={color === 'white' ? 'e.g. White: 1.e4 Italian' : 'e.g. Black vs 1.e4: Caro-Kann'}
        aria-label="Repertoire name"
        autoFocus={autoFocus}
      />
      <div className="seg" role="radiogroup" aria-label="Your side">
        {(['white', 'black'] as const).map((c) => (
          <button type="button" key={c} role="radio" aria-checked={color === c} className={color === c ? 'on' : ''} onClick={() => setColor(c)}>
            I play {c === 'white' ? 'White' : 'Black'}
          </button>
        ))}
      </div>
      <button className="primary" type="submit" disabled={!name.trim()}>Create</button>
    </form>
  )
}

/** The list behind the circle at the top of the rail: switch, add, rename and delete repertoires. */
export function RepSwitcher({ repertoires, summaries, current, page, startWithNew, onDone }: Props) {
  const [adding, setAdding] = useState(!!startWithNew || repertoires.length === 0)
  const [menuFor, setMenuFor] = useState<number | null>(null)
  const [renaming, setRenaming] = useState<number | null>(null)

  const remove = async (r: Repertoire) => {
    onDone()
    const snapshot = await deleteRepertoire(r.id!)
    if (!snapshot) return
    if (r.id === current?.id) location.hash = '#/'
    showToast(`Deleted ${r.name}`, {
      label: 'Undo',
      run: async () => {
        await restoreRepertoire(snapshot)
        location.hash = href('build', r.id!)
      },
    })
  }

  return (
    <div className="switcher">
      <div className="pop-label">Repertoires</div>
      {repertoires.map((r) => {
        const s = summaries?.get(r.id!)
        return (
          <div className={`rep-row${r.id === current?.id ? ' on' : ''}`} key={r.id}>
            {renaming === r.id ? (
              <input
                className="rename"
                autoFocus
                defaultValue={r.name}
                aria-label="New name"
                onFocus={(e) => e.target.select()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                  if (e.key === 'Escape') {
                    e.stopPropagation()
                    setRenaming(null)
                  }
                }}
                onBlur={(e) => {
                  if (e.target.value.trim()) void renameRepertoire(r.id!, e.target.value)
                  setRenaming(null)
                }}
              />
            ) : (
              <a className="rep-link" href={href(page, r.id!)} onClick={onDone}>
                <span className={`side-dot ${r.color}`} />
                <span className="rep-text">
                  <b>{r.name}</b>
                  <small>{s?.moves ?? 0} {s?.moves === 1 ? 'move' : 'moves'}</small>
                </span>
                <span className="rep-due">{dueLabel(s)}</span>
              </a>
            )}
            <button className="icon-btn" aria-label={`More for ${r.name}`} aria-expanded={menuFor === r.id} onClick={() => setMenuFor(menuFor === r.id ? null : r.id!)}>
              <Icon name="more" size={18} />
            </button>
            {menuFor === r.id && (
              <div className="row-menu">
                <button onClick={() => { setMenuFor(null); setRenaming(r.id!) }}>Rename</button>
                <button className="danger" onClick={() => void remove(r)}>Delete</button>
              </div>
            )}
          </div>
        )
      })}
      <div className="pop-sep" />
      {adding ? (
        <NewRepertoireForm
          autoFocus
          onCreated={(id) => {
            onDone()
            location.hash = href('build', id)
          }}
        />
      ) : (
        <button className="pop-action" onClick={() => setAdding(true)}>
          <Icon name="plus" size={18} /> New repertoire
        </button>
      )}
      {current && page === 'build' && (
        <button className="pop-action muted" onClick={() => { onDone(); send({ type: 'import' }) }}>
          <Icon name="upload" size={18} /> Import a PGN into {current.name}
        </button>
      )}
    </div>
  )
}
