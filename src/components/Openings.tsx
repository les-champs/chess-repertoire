import { useRef, useState } from 'react'
import { childFolders, createFolder, createRepertoire, db, deleteFolder, deleteRepertoire, deleteShortcut, folderAncestors, folderAt, keepMoves, restoreRepertoire, setFolderPath, undoKept, type Folder, type Shortcut } from '../lib/db'
import { backupOverdue, requestPersist } from '../lib/backup'
import { START_FEN, type Color } from '../lib/chess'
import { homeOf, moveName, samePath } from '../lib/lines'
import { send, useCommands } from '../lib/bus'
import { showToast } from '../lib/toast'
import { pushUndo } from '../lib/undo'
import type { Shelf } from '../lib/useLibrary'
import { Icon } from './Icon'
import { Popover } from './Popover'
import { SettingsMenu } from './SettingsMenu'

interface Props {
  library: Shelf[]
  /** What is open: a repertoire, and an opening in it (null: all of it). */
  repertoireId: number
  opening: number | null
  /** The moves on the board. */
  here: string[]
  /** Saved positions of the open opening that no line in the sheet starts at. */
  loose: Shortcut[]
  onOpen: (repertoireId: number, opening: number | null, path?: string[]) => void
  /** Something new was made: open it and type its name. */
  onMade: (repertoireId: number, opening: number | null, path: string[]) => void
}

type Menu = 'new' | 'settings' | 'row' | null

/** The left side: your repertoires with the openings in them, and the gear. */
export function Openings({ library, repertoireId, opening, here, loose, onOpen, onMade }: Props) {
  const [menu, setMenu] = useState<Menu>(null)
  const newKey = useRef<HTMLButtonElement>(null)
  const gear = useRef<HTMLButtonElement>(null)
  const more = useRef<HTMLButtonElement>(null)
  const close = () => setMenu(null)
  const toggle = (m: Menu) => setMenu((o) => (o === m ? null : m))
  const shelf = library.find((s) => s.repertoire.id === repertoireId)!
  const { folders } = shelf
  const open = folders.find((f) => f.id === opening)
  const hasData = library.some((s) => s.edges.length > 0)
  const overdue = backupOverdue(hasData)
  const taken = folders.some((f) => f.path && samePath(f.path, here))

  const newRepertoire = async (color: Color) => {
    close()
    const id = await createRepertoire(color === 'white' ? 'White' : 'Black', color)
    void requestPersist()
    pushUndo(() => deleteRepertoire(id))
    onMade(id, null, [])
  }
  /** An opening that starts at the position on the board; moves being tried are kept with it. */
  const newFromHere = async () => {
    close()
    const kept = await keepMoves(repertoireId, START_FEN, here)
    const id = await createFolder(repertoireId, '', here, folderAt(folders, here)?.id)
    pushUndo(async () => {
      await deleteFolder(id)
      await undoKept(kept)
    })
    onMade(repertoireId, id, here)
  }
  const newBlank = async () => {
    close()
    const id = await createFolder(repertoireId, '', [])
    pushUndo(() => deleteFolder(id))
    onMade(repertoireId, id, [])
  }

  useCommands((c) => {
    if (c.type === 'settings') setMenu('settings')
    else if (c.type === 'new-repertoire') void newRepertoire(c.color)
    else if (c.type === 'new') setMenu('new')
  })

  const removeOpening = async (f: Folder) => {
    close()
    const removed = await deleteFolder(f.id!)
    const inside = removed.length - 1
    onOpen(repertoireId, f.parentId ?? null, here)
    const undo = pushUndo(async () => {
      await db.folders.bulkPut(removed)
      onOpen(repertoireId, f.id!, here)
    })
    showToast(`${f.name || 'Untitled'}${inside ? ` and ${inside} in it` : ''} removed. The moves are still in ${shelf.repertoire.name}.`, { label: 'Undo', run: () => void undo() })
  }
  const removeRepertoire = async () => {
    close()
    const snapshot = await deleteRepertoire(repertoireId)
    if (!snapshot) return
    location.hash = '#/'
    const undo = pushUndo(async () => {
      await restoreRepertoire(snapshot)
      onOpen(repertoireId, null)
    })
    showToast(`${snapshot.repertoire.name} deleted.`, { label: 'Undo', run: () => void undo() })
  }
  const forget = async (f: Folder, s: Shortcut) => {
    await deleteShortcut(f.id!, s.id)
    const undo = pushUndo(() => db.folders.put(f))
    showToast(`${s.name} removed.`, { label: 'Undo', run: () => void undo() })
  }
  const startHere = async (f: Folder) => {
    close()
    await setFolderPath(f.id!, here)
    pushUndo(() => db.folders.put(f))
  }

  // Openings inside an opening show when it, or something in it, is open.
  const branch = new Set(open ? [open.id!, ...folderAncestors(folders, open.id!).map((f) => f.id!)] : [])
  const moreKey = (name: string) => (
    <button ref={more} className={`more${menu === 'row' ? ' on' : ''}`} onClick={() => toggle('row')} aria-label={`More for ${name}`} aria-expanded={menu === 'row'}>
      <Icon name="more" size={16} />
    </button>
  )
  const rows = (s: Shelf, parent: number | undefined, depth: number): React.ReactNode[] =>
    childFolders(s.folders, parent).flatMap((f) => {
      const on = s === shelf && f.id === opening
      const home = homeOf(f, s.folders)
      const due = s.dueIn.get(f.id!) ?? 0
      return [
        <div key={f.id} className={`row${on ? ' on' : ''}${depth ? ' in' : ''}`} style={depth ? { paddingLeft: 8 + depth * 14 } : undefined}>
          <button className="row-main" onClick={() => onOpen(s.repertoire.id!, f.id!, home ?? [])} aria-current={on || undefined}>
            <b>{f.name || 'Untitled'}</b>
            {!depth && <small>{home?.length ? moveName(home.length - 1, home.at(-1)!) : '–'}</small>}
          </button>
          {on && moreKey(f.name)}
          {due > 0 && <i title={`${due} due`}>{due}</i>}
        </div>,
        ...(on
          ? loose.map((l) => (
              <div key={`${f.id} ${l.id}`} className="row in loose" style={{ paddingLeft: 22 + depth * 14 }}>
                <button className="row-main" onClick={() => onOpen(s.repertoire.id!, f.id!, l.path)}><b>{l.name}</b></button>
                <button className="more" onClick={() => void forget(f, l)} aria-label={`Remove ${l.name}`}><Icon name="close" size={13} /></button>
              </div>
            ))
          : []),
        ...(s === shelf && branch.has(f.id!) ? rows(s, f.id, depth + 1) : []),
      ]
    })

  return (
    <nav className="mod openings" aria-label="Openings">
      <div className="bar">
        <button ref={newKey} className={`key wide${menu === 'new' ? ' on' : ''}`} onClick={() => toggle('new')} aria-expanded={menu === 'new'}>New opening</button>
        <button ref={gear} className={`key sq${menu === 'settings' ? ' on' : ''}`} onClick={() => toggle('settings')} aria-label={`Settings${overdue ? ', backup overdue' : ''}`}>
          <Icon name="settings" size={17} />
          {overdue && <i className="amber-dot corner" />}
        </button>
      </div>
      <div className="list">
        {library.map((s) => {
          const on = s === shelf && opening == null
          return (
            <div key={s.repertoire.id} className="group">
              <div className={`row side${on ? ' on' : ''}`}>
                <button className="row-main" onClick={() => onOpen(s.repertoire.id!, null, [])} aria-current={on || undefined}>
                  <span className={`disc ${s.repertoire.color}`} />
                  <b>{s.repertoire.name}</b>
                </button>
                {on && moreKey(s.repertoire.name)}
                {s.due > 0 && (on || !s.folders.length) && <i title={`${s.due} due`}>{s.due}</i>}
              </div>
              {rows(s, undefined, 0)}
            </div>
          )
        })}
      </div>

      {menu === 'new' && (
        <Popover anchor={newKey} onClose={close} label="New opening">
          {here.length > 0 && !taken && (
            <button className="pop-action" onClick={() => void newFromHere()}>From {moveName(here.length - 1, here.at(-1)!)}</button>
          )}
          <button className="pop-action" onClick={() => void newBlank()}>From the start</button>
          <div className="pop-sep" />
          <button className="pop-action" onClick={() => void newRepertoire('white')}><span className="disc white" />White repertoire</button>
          <button className="pop-action" onClick={() => void newRepertoire('black')}><span className="disc black" />Black repertoire</button>
          <div className="pop-sep" />
          <button className="pop-action" onClick={() => { close(); send({ type: 'import' }) }}>Import a PGN…</button>
        </Popover>
      )}
      {menu === 'settings' && (
        <Popover anchor={gear} onClose={close} label="Settings">
          <SettingsMenu hasData={hasData} onDone={close} />
        </Popover>
      )}
      {menu === 'row' && (
        <Popover anchor={more} onClose={close} label="Options">
          {open ? (
            <>
              {here.length > 0 && !(open.path && samePath(open.path, here)) && (
                <button className="pop-action" onClick={() => void startHere(open)}>Start at {moveName(here.length - 1, here.at(-1)!)}</button>
              )}
              <button className="pop-action danger" onClick={() => void removeOpening(open)}>Remove opening</button>
            </>
          ) : (
            <button className="pop-action danger" onClick={() => void removeRepertoire()}>Delete repertoire</button>
          )}
        </Popover>
      )}
    </nav>
  )
}
