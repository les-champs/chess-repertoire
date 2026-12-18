import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, describeBackup, importAll } from './lib/db'
import { Builder } from './pages/Builder'
import { Train } from './pages/Train'
import { Rail } from './components/Rail'
import { Board } from './components/Board'
import { CommandPalette } from './components/CommandPalette'
import { Dialog } from './components/Dialog'
import { Toasts } from './components/Toasts'
import { NewRepertoireForm } from './components/RepSwitcher'
import { useCommands } from './lib/bus'
import { href, lastPlace, parseRoute, rememberPlace, type Route } from './lib/nav'
import { showToast } from './lib/toast'
import { useSummaries } from './lib/useSummaries'
import { START_FEN } from './lib/chess'

function useRoute(): Route {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const onChange = () => setHash(location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return parseRoute(hash)
}

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null
  return !!t && (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t.isContentEditable)
}

const SHORTCUTS: [string, string][] = [
  ['⌘K or /', 'Search and commands'],
  ['← →', 'Back and forward through the line'],
  ['Home / End', 'Start / end of the main line'],
  ['F', 'Flip the board'],
  ['X  E  P', 'Explorer, Engine, saved Positions'],
  ['N', 'Write a note on the current move'],
  ['Delete', 'Delete the current move (Undo appears)'],
  ['D', 'Train from the position on the board'],
  ['B  T', 'Build, Train'],
  ['Enter', 'Train: start, next line'],
  ['H', 'Train: hint (outlines the piece to move)'],
  ['Space', 'Train: show the answer'],
  ['Esc', 'Leave Train, close menus'],
]

export default function App() {
  const route = useRoute()
  const repertoires = useLiveQuery(() => db.repertoires.orderBy('name').toArray(), [])
  const summaries = useSummaries()
  const current = route.page === 'root' ? undefined : repertoires?.find((r) => r.id === route.id)
  const [palette, setPalette] = useState(false)
  const [shortcuts, setShortcuts] = useState(false)
  const [restore, setRestore] = useState<{ data: unknown; summary: ReturnType<typeof describeBackup>; name: string } | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  // There is no home page: open the page and repertoire you were last on, or the first one.
  useEffect(() => {
    if (!repertoires?.length) return
    if (route.page !== 'root' && current) return
    const last = lastPlace()
    const target = last && repertoires.some((r) => r.id === last.id) ? last : { page: 'build' as const, id: repertoires[0].id! }
    location.replace(href(target.page, target.id))
  }, [route, repertoires, current])

  useEffect(() => {
    if (route.page !== 'root' && current) {
      rememberPlace(route.page, current.id!)
      document.title = `${current.name} · Opening Repertoire`
    }
  }, [route, current])

  useCommands((c) => {
    if (c.type === 'palette') setPalette(true)
    else if (c.type === 'shortcuts') setShortcuts(true)
    else if (c.type === 'restore') fileInput.current?.click()
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((p) => !p)
        return
      }
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey || palette) return
      if (e.key === '/') setPalette(true)
      else if (e.key === '?') setShortcuts(true)
      else if ((e.key === 'b' || e.key === 'B') && current && route.page !== 'build') location.hash = href('build', current.id!)
      else if ((e.key === 't' || e.key === 'T') && current && route.page !== 'train') location.hash = href('train', current.id!)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [palette, current, route.page])

  const pickedFile = async (file: File) => {
    try {
      const data: unknown = JSON.parse(await file.text())
      setRestore({ data, summary: describeBackup(data), name: file.name })
    } catch (err) {
      showToast(err instanceof SyntaxError ? "That file isn't a backup." : err instanceof Error ? err.message : 'Could not read that file.')
    }
  }

  const page = route.page === 'root' ? 'build' : route.page
  const firstRun = repertoires?.length === 0

  let content
  if (!repertoires) content = null
  else if (firstRun) content = <FirstRun onRestore={() => fileInput.current?.click()} />
  else if (route.page === 'build' && current) content = <Builder key={current.id} repertoire={current} />
  else if (route.page === 'train' && current) content = <Train key={current.id} repertoire={current} />

  return (
    <div className={`app${route.page === 'train' && current ? ' focus' : ''}${firstRun ? ' first-run' : ''}`}>
      {repertoires && !(route.page === 'train' && current) && (
        <Rail repertoires={repertoires} summaries={summaries} current={current} page={page} />
      )}
      <main className="main">{content}</main>

      {palette && repertoires && <CommandPalette repertoires={repertoires} current={current} page={route.page} onClose={() => setPalette(false)} />}
      {shortcuts && (
        <Dialog title="Keyboard shortcuts" onClose={() => setShortcuts(false)}>
          <dl className="keys">
            {SHORTCUTS.map(([k, what]) => (
              <div key={k}>
                <dt><kbd>{k}</kbd></dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </Dialog>
      )}
      {restore && (
        <Dialog title="Restore this backup?" onClose={() => setRestore(null)}>
          <p>
            <b>{restore.name}</b> has {restore.summary.repertoires} repertoire{restore.summary.repertoires === 1 ? '' : 's'} and{' '}
            {restore.summary.moves} moves
            {restore.summary.exportedAt && `, saved ${new Date(restore.summary.exportedAt).toLocaleDateString()}`}.
          </p>
          <p className="muted">It replaces everything in this browser now, including your review history. Export a backup first if you might want the current data back.</p>
          <div className="button-row end">
            <button className="quiet" onClick={() => setRestore(null)}>Cancel</button>
            <button
              className="primary danger-fill"
              onClick={async () => {
                const data = restore.data
                setRestore(null)
                try {
                  await importAll(data)
                  showToast('Backup restored.')
                  location.hash = '#/'
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Could not restore that backup.')
                }
              }}
            >
              Replace everything
            </button>
          </div>
        </Dialog>
      )}
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void pickedFile(f)
          e.target.value = ''
        }}
      />
      <Toasts />
    </div>
  )
}

/** First visit: Build itself asks for the first repertoire, next to an empty board. */
function FirstRun({ onRestore }: { onRestore: () => void }) {
  return (
    <div className="build">
      <section className="board-area">
        <div className="board-row">
          <div className="eval-line off" aria-hidden="true" />
          <Board fen={START_FEN} orientation="white" disabled />
        </div>
      </section>
      <section className="column first">
        <header className="col-head">
          <div className="eyebrow">Welcome</div>
          <h1 className="title big">Start your first repertoire</h1>
        </header>
        <p className="muted">Name it after the openings it covers. You can add more later from the circle at the top left.</p>
        <NewRepertoireForm big autoFocus onCreated={(id) => (location.hash = href('build', id))} />
        <p className="muted small">Then play moves on the board to add them, or import a PGN.</p>
        <p className="first-alt muted small">
          Used this app before? <button className="link" onClick={onRestore}>Restore a backup</button>
        </p>
      </section>
    </div>
  )
}
