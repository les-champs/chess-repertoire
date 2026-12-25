import { useEffect, useMemo, useRef, useState } from 'react'
import { createRepertoire, db, describeBackup, importAll } from './lib/db'
import { Workspace } from './pages/Workspace'
import { Board } from './components/Board'
import { CommandPalette } from './components/CommandPalette'
import { Dialog } from './components/Dialog'
import { Toasts } from './components/Toasts'
import { useCommands } from './lib/bus'
import { href, lastPlace, parseRoute, rememberPlace, type Route } from './lib/nav'
import { showToast } from './lib/toast'
import { requestPersist } from './lib/backup'
import { isCovered, isTyping } from './lib/keys'
import { clearUndo } from './lib/undo'
import { useLibrary } from './lib/useLibrary'
import { START_FEN, type Color } from './lib/chess'

function useRoute(): Route {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const onChange = () => setHash(location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return parseRoute(hash)
}

const SHORTCUTS: [string, string][] = [
  ['↵', 'Add the moves in hand'],
  ['R', 'Replace your move with them'],
  ['Esc', 'Put them back'],
  ['← →', 'Back and forward'],
  ['↑ ↓', 'Line above, line below'],
  ['Home  End', 'Start of the opening, end of the line'],
  ['1 – 8', 'Try a move from the table'],
  ['N', 'Note'],
  ['S', 'Name the line from this move'],
  ['M', 'Mark: none, ?!, ?, ??'],
  ['L', 'Make it the main line'],
  ['⌫', 'Delete the move and what follows'],
  ['⌘Z', 'Undo'],
  ['F', 'Flip the board'],
  ['E  G', 'Engine, Masters or Lichess games'],
  ['T', 'Train the opening'],
  ['D', 'Train from this position'],
  ['H  Space', 'Training: hint, show the move'],
  ['↵', 'Training: next line'],
  ['⌘K  /', 'Search'],
]

export default function App() {
  const route = useRoute()
  const library = useLibrary()
  const repertoires = useMemo(() => library?.map((s) => s.repertoire), [library])
  const current = route.page === 'root' ? undefined : library?.find((s) => s.repertoire.id === route.id)
  const [palette, setPalette] = useState(false)
  const [shortcuts, setShortcuts] = useState(false)
  const [restore, setRestore] = useState<{ data: unknown; summary: ReturnType<typeof describeBackup>; name: string } | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  // There is no home page: open the page and repertoire you were last on, or the first one.
  useEffect(() => {
    if (!repertoires?.length) return
    if (route.page !== 'root' && current) return
    let left = false
    const id = route.page === 'root' ? null : route.id
    void (async () => {
      // One made (or brought back) a moment ago may not be in the list yet: wait for it.
      if (id != null && (await db.repertoires.get(id))) return
      if (left) return
      const last = lastPlace()
      const target = last && repertoires.some((r) => r.id === last.id) ? last : { page: 'build' as const, id: repertoires[0].id! }
      location.replace(href(target.page, target.id))
    })()
    return () => {
      left = true
    }
  }, [route, repertoires, current])

  useEffect(() => {
    if (route.page !== 'root' && current) {
      rememberPlace(route.page, current.repertoire.id!)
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
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey || isCovered()) return
      if (e.key === '/') setPalette(true)
      else if (e.key === '?') setShortcuts(true)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const pickedFile = async (file: File) => {
    try {
      const data: unknown = JSON.parse(await file.text())
      setRestore({ data, summary: describeBackup(data), name: file.name })
    } catch (err) {
      showToast(err instanceof SyntaxError ? "That file isn't a backup." : err instanceof Error ? err.message : 'Could not read that file.')
    }
  }

  return (
    <div className={`app${library?.length === 0 ? ' first-run' : ''}`}>
      {library?.length === 0 && <FirstRun onRestore={() => fileInput.current?.click()} />}
      {library && current && route.page !== 'root' && <Workspace library={library} shelf={current} page={route.page} />}

      {palette && repertoires && <CommandPalette repertoires={repertoires} current={current?.repertoire} page={route.page} onClose={() => setPalette(false)} />}
      {shortcuts && (
        <Dialog title="Keyboard shortcuts" onClose={() => setShortcuts(false)}>
          <dl className="keys">
            {SHORTCUTS.map(([k, what]) => (
              <div key={what}>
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
            <button className="key" onClick={() => setRestore(null)}>Cancel</button>
            <button
              className="key danger"
              onClick={async () => {
                const data = restore.data
                setRestore(null)
                try {
                  await importAll(data)
                  clearUndo()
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

/** First visit: which side is it for? */
function FirstRun({ onRestore }: { onRestore: () => void }) {
  const start = async (color: Color) => {
    const id = await createRepertoire(color === 'white' ? 'White' : 'Black', color)
    void requestPersist()
    location.hash = href('build', id)
  }
  return (
    <>
      <section className="mod middle" aria-label="Board">
        <div className="bar" />
        <Board fen={START_FEN} orientation="white" disabled />
      </section>
      <section className="mod right" aria-label="Start">
        <div className="lcd sheet">
          <div className="say">
            <b>Your first repertoire</b>
            <div className="bar">
              <button className="key" onClick={() => void start('white')}><span className="disc white" />White</button>
              <button className="key" onClick={() => void start('black')}><span className="disc black" />Black</button>
            </div>
            <button className="link" onClick={onRestore}>Restore a backup</button>
          </div>
        </div>
      </section>
    </>
  )
}
