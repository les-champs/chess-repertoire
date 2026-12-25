import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, folderAncestors, type Repertoire } from '../lib/db'
import { formatLine } from '../lib/chess'
import { send, type Command } from '../lib/bus'
import { goToPosition, href, type Page } from '../lib/nav'
import { highlight, rank } from '../lib/search'
import { indexEdges, pathTo } from '../lib/tree'
import { downloadBackup } from '../lib/backup'
import { Icon, type IconName } from './Icon'

interface Item {
  id: string
  group: 'Actions' | 'Repertoires' | 'Openings and lines' | 'Notes'
  icon: IconName
  title: string
  sub?: string
  keys?: string
  /** Extra words to match on that aren't shown. */
  words?: string
  run: () => void
}

interface Props {
  repertoires: Repertoire[]
  current?: Repertoire
  page: Page | 'root'
  onClose: () => void
}

const GROUPS: Item['group'][] = ['Actions', 'Openings and lines', 'Repertoires', 'Notes']
const PER_GROUP = 5

function Marked({ query, text }: { query: string; text: string }) {
  return (
    <>
      {highlight(query, text).map(([t, m], i) => (m ? <mark key={i}>{t}</mark> : <span key={i}>{t}</span>))}
    </>
  )
}

/** ⌘K: find openings, lines, notes and repertoires, and run any command. */
export function CommandPalette({ repertoires, current, page, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const folders = useLiveQuery(() => db.folders.toArray(), [])
  // Moves with a note or a name, from every repertoire.
  const marked = useLiveQuery(() => db.moves.filter((m) => !!m.comment || !!m.name).toArray(), [])
  const repName = (id: number) => repertoires.find((r) => r.id === id)?.name ?? ''

  const items = useMemo(() => {
    const out: Item[] = []
    const cmd = (c: Command) => () => send(c)
    const onBuild = page === 'build' && current
    if (current) {
      if (page !== 'train') out.push({ id: 'train', group: 'Actions', icon: 'train', title: `Train ${current.name}`, keys: 'T', words: 'review practice drill', run: () => (location.hash = href('train', current.id!)) })
      if (page !== 'build') out.push({ id: 'build', group: 'Actions', icon: 'close', title: 'Stop training', keys: 'Esc', run: () => (location.hash = href('build', current.id!)) })
    }
    if (onBuild) {
      out.push(
        { id: 'drill', group: 'Actions', icon: 'play', title: 'Train from this position', keys: 'D', words: 'drill practice here', run: cmd({ type: 'drill-here' }) },
        { id: 'new-opening', group: 'Actions', icon: 'plus', title: 'New opening', words: 'folder create add', run: cmd({ type: 'new' }) },
        { id: 'engine', group: 'Actions', icon: 'search', title: 'Engine on or off', keys: 'E', words: 'stockfish evaluation analysis', run: cmd({ type: 'engine' }) },
        { id: 'games', group: 'Actions', icon: 'search', title: 'Masters or Lichess games', keys: 'G', words: 'explorer database', run: cmd({ type: 'games' }) },
        { id: 'flip', group: 'Actions', icon: 'flip', title: 'Flip board', keys: 'F', run: cmd({ type: 'flip' }) },
        { id: 'import', group: 'Actions', icon: 'upload', title: 'Import PGN…', words: 'study lichess paste file', run: cmd({ type: 'import' }) },
      )
    }
    out.push(
      { id: 'new-white', group: 'Actions', icon: 'plus', title: 'New White repertoire', words: 'create add', run: cmd({ type: 'new-repertoire', color: 'white' }) },
      { id: 'new-black', group: 'Actions', icon: 'plus', title: 'New Black repertoire', words: 'create add', run: cmd({ type: 'new-repertoire', color: 'black' }) },
      { id: 'export', group: 'Actions', icon: 'download', title: 'Export backup', words: 'save download', run: () => void downloadBackup() },
      { id: 'restore', group: 'Actions', icon: 'upload', title: 'Restore backup…', words: 'import load', run: cmd({ type: 'restore' }) },
      { id: 'settings', group: 'Actions', icon: 'settings', title: 'Settings', run: cmd({ type: 'settings' }) },
      { id: 'keys', group: 'Actions', icon: 'keyboard', title: 'Keyboard shortcuts', keys: '?', words: 'help keys', run: cmd({ type: 'shortcuts' }) },
    )
    for (const r of repertoires) {
      if (r.id === current?.id) continue
      out.push({ id: `rep-${r.id}`, group: 'Repertoires', icon: 'repertoire', title: r.name, sub: r.color === 'white' ? 'White' : 'Black', words: 'switch open', run: () => (location.hash = href('build', r.id!)) })
    }
    for (const f of folders ?? []) {
      const inside = folderAncestors(folders!, f.id!).map((a) => a.name)
      if (f.path) {
        const home = f.path
        out.push({
          id: `folder-${f.id}`,
          group: 'Openings and lines',
          icon: 'folder',
          title: f.name || 'Untitled',
          sub: `${[...inside, repName(f.repertoireId)].join(' · ')}${home.length ? ` · ${formatLine(home)}` : ''}`,
          run: () => goToPosition(f.repertoireId, home, f.id),
        })
      }
      for (const s of f.shortcuts) {
        out.push({
          id: `pos-${f.id}-${s.id}`,
          group: 'Openings and lines',
          icon: 'pin',
          title: s.name,
          sub: `${[...inside, f.name].join(' · ')} · ${repName(f.repertoireId)}${s.path.length ? ` · ${formatLine(s.path)}` : ''}`,
          run: () => goToPosition(f.repertoireId, s.path),
        })
      }
    }
    for (const m of marked ?? []) {
      const run = async () => {
        // Find a way to the move from the start, then open the position after it.
        const edges = await db.moves.where('repertoireId').equals(m.repertoireId).toArray()
        const path = pathTo(indexEdges(edges), m.fromFen)
        if (path) goToPosition(m.repertoireId, [...path, m.san])
      }
      const sub = `${m.san} · ${repName(m.repertoireId)}`
      if (m.name) out.push({ id: `line-${m.id}`, group: 'Openings and lines', icon: 'pin', title: m.name, sub, run })
      if (m.comment) out.push({ id: `note-${m.id}`, group: 'Notes', icon: 'note', title: m.comment, sub, run })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repertoires, current, page, folders, marked])

  // With no query, show everything but the notes: they appear when you search.
  const results = useMemo(() => {
    const grouped = GROUPS.map((g) => {
      const pool = items.filter((i) => i.group === g)
      if (!query.trim() && g === 'Notes') return [g, []] as const
      const limit = !query.trim() && g === 'Actions' ? 8 : PER_GROUP
      return [g, rank(pool, query, (i) => `${i.title} ${i.sub ?? ''} ${i.words ?? ''}`, limit)] as const
    })
    return grouped.filter(([, list]) => list.length)
  }, [items, query])
  const flat = results.flatMap(([, list]) => list)

  useEffect(() => {
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const run = (item?: Item) => {
    if (!item) return
    onClose()
    item.run()
  }

  return (
    <div className="backdrop palette-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Search and commands">
        <div className="palette-input">
          <Icon name="search" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            placeholder="Search"
            aria-label="Search"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={flat[active] ? `pal-${flat[active].id}` : undefined}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') setActive((a) => Math.min(flat.length - 1, a + 1))
              else if (e.key === 'ArrowUp') setActive((a) => Math.max(0, a - 1))
              else if (e.key === 'Enter') run(flat[active])
              else if (e.key === 'Escape') onClose()
              else return
              e.preventDefault()
            }}
          />
        </div>
        <div className="palette-list" id="palette-list" role="listbox" ref={list}>
          {flat.length === 0 && <p className="muted palette-empty">Nothing matches “{query}”.</p>}
          {results.map(([group, groupItems]) => (
            <div key={group} className="palette-group">
              <div className="pop-label">{group}</div>
              {groupItems.map((item) => {
                const i = flat.indexOf(item)
                return (
                  <button
                    key={item.id}
                    id={`pal-${item.id}`}
                    role="option"
                    aria-selected={i === active}
                    data-active={i === active}
                    className={`palette-item${i === active ? ' on' : ''}`}
                    onPointerMove={() => setActive(i)}
                    onClick={() => run(item)}
                  >
                    <span className="palette-icon"><Icon name={item.icon} size={18} /></span>
                    <span className="palette-text">
                      <b><Marked query={query} text={item.title} /></b>
                      {item.sub && <small><Marked query={query} text={item.sub} /></small>}
                    </span>
                    {item.keys && <kbd>{item.keys}</kbd>}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
