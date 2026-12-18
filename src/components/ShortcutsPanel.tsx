import { useRef, useState, type KeyboardEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { formatLine } from '../lib/chess'
import {
  addShortcut,
  childFolders,
  folderAncestors,
  folderAt,
  createFolder,
  db,
  deleteFolder,
  deleteShortcut,
  renameFolder,
  renameShortcut,
  setFolderPath,
  type Folder,
} from '../lib/db'
import { showToast } from '../lib/toast'

interface Props {
  repertoireId: number
  /** Moves leading to the position on the board now. */
  currentPath: string[]
  onGo: (path: string[]) => void
  /** True while the new-folder name box is open (opened by "+ Folder" in the tab row). */
  addingFolder: boolean
  onAddingFolderChange: (open: boolean) => void
}

/** What is being typed into right now: a new shortcut, or a new name. */
type Editing =
  | { kind: 'rename-folder'; folderId: number }
  | { kind: 'new-subfolder'; folderId: number }
  | { kind: 'new-shortcut'; folderId: number }
  | { kind: 'rename-shortcut'; folderId: number; shortcutId: string }

/** A one-line text box: Enter saves, Escape (or an empty name) cancels. */
function NameInput({ initial, placeholder, onSave, onCancel }: {
  initial: string
  placeholder: string
  onSave: (name: string) => void
  onCancel: () => void
}) {
  const [value, setValue] = useState(initial)
  // Enter followed by the blur that comes with closing the box must not save twice.
  const done = useRef(false)
  const finish = (save: boolean) => {
    if (done.current) return
    done.current = true
    if (save && value.trim()) onSave(value)
    else onCancel()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') finish(true)
    else if (e.key === 'Escape') finish(false)
  }
  return (
    <input
      className="name-input"
      autoFocus
      value={value}
      placeholder={placeholder}
      onChange={(e) => setValue(e.target.value)}
      onFocus={(e) => e.target.select()}
      onKeyDown={onKeyDown}
      onBlur={() => finish(true)}
    />
  )
}

const samePath = (a: string[], b: string[]) => a.length === b.length && a.every((m, i) => m === b[i])
const lineTitle = (path: string[]) => (path.length ? formatLine(path) : 'Starting position')

/**
 * Folders of shortcuts (e.g. "French" → Winawer, Advance…), which can hold
 * folders of their own. Only one branch shows at a time: the folders leading to
 * the current folder, then what is inside it. The current folder is the one the
 * board's position belongs to, unless you pick another. Clicking a folder or a
 * shortcut jumps the board there.
 */
export function ShortcutsPanel({ repertoireId, currentPath, onGo, addingFolder, onAddingFolderChange }: Props) {
  const folders = useLiveQuery(
    () => db.folders.where('repertoireId').equals(repertoireId).sortBy('order'),
    [repertoireId],
  )
  const all = folders ?? []
  const [editing, setEditing] = useState<Editing | null>(null)
  const stop = () => setEditing(null)
  // A position inside a folder's line can only be saved into that folder (the deepest one).
  // Elsewhere, only folders without a starting position take it.
  const owner = folderAt(all, currentPath)
  const canAddTo = (f: Folder) => (owner ? owner.id === f.id : !f.path)

  // Which folder is shown: undefined follows the board; null is the top level; a number is one you picked.
  const [picked, setPicked] = useState<number | null | undefined>(undefined)
  const [ownerSeen, setOwnerSeen] = useState(owner?.id)
  if (ownerSeen !== owner?.id) {
    // The board moved into another folder's line: follow it again.
    setOwnerSeen(owner?.id)
    setPicked(undefined)
  }
  const pickedFolder = picked == null ? null : all.find((f) => f.id === picked) ?? null
  const current = picked === undefined ? owner : pickedFolder
  const branch = current ? [...folderAncestors(all, current.id!), current] : []

  const enter = (f: Folder) => {
    if (f.path) {
      onGo(f.path)
      setPicked(f.id)
    } else setPicked(f.id)
  }

  const folderRow = (folder: Folder, depth: number, kind: 'branch' | 'current' | 'child') => {
    const id = folder.id!
    const renaming = editing?.kind === 'rename-folder' && editing.folderId === id
    const count = childFolders(all, id).length + folder.shortcuts.length
    const home = folder.path
    const atHome = !!home && samePath(home, currentPath)
    return (
      <div className={`folder-row${kind === 'current' ? ' open' : ''}`} key={id} style={{ paddingLeft: depth * 14 }}>
        <span className="caret" aria-hidden="true">{kind === 'child' ? '▸' : '▾'}</span>
        {renaming ? (
          <NameInput
            initial={folder.name}
            placeholder="Folder name"
            onSave={(name) => { void renameFolder(id, name); stop() }}
            onCancel={stop}
          />
        ) : (
          <button
            className={`folder-name${atHome ? ' current' : ''}`}
            onClick={() => enter(folder)}
            title={home ? lineTitle(home) : 'Open folder'}
          >
            {folder.name}
            {kind === 'child' && count > 0 && <span className="muted"> ({count})</span>}
          </button>
        )}
        <span className="row-actions">
          <button
            className="icon-btn"
            onClick={() => { void setFolderPath(id, currentPath); showToast(`${folder.name} now opens at ${lineTitle(currentPath)}`) }}
            disabled={atHome}
            title="Make the position on the board this folder's starting position"
            aria-label={`Set ${folder.name}'s position to the board`}
          >
            ⌖
          </button>
          <button className="icon-btn" onClick={() => setEditing({ kind: 'rename-folder', folderId: id })} title="Rename folder" aria-label={`Rename ${folder.name}`}>✎</button>
          <button
            className="icon-btn danger"
            title="Delete folder (and the folders inside it)"
            aria-label={`Delete ${folder.name}`}
            onClick={async () => {
              const removed = await deleteFolder(id)
              const inside = removed.length - 1
              showToast(`Deleted the folder ${folder.name}${inside ? ` and ${inside} inside it` : ''}`, { label: 'Undo', run: () => void db.folders.bulkPut(removed) })
            }}
          >
            ✕
          </button>
        </span>
      </div>
    )
  }

  const contents = (folder: Folder, depth: number) => {
    const id = folder.id!
    return (
      <div className="folder-body" style={{ paddingLeft: depth * 14 }}>
        {childFolders(all, id).map((c) => folderRow(c, 0, 'child'))}
        <ul className="shortcut-list">
          {folder.shortcuts.map((s) =>
            editing?.kind === 'rename-shortcut' && editing.shortcutId === s.id ? (
              <li key={s.id}>
                <NameInput
                  initial={s.name}
                  placeholder="Shortcut name"
                  onSave={(name) => { void renameShortcut(id, s.id, name); stop() }}
                  onCancel={stop}
                />
              </li>
            ) : (
              <li key={s.id}>
                <button className={`shortcut${samePath(s.path, currentPath) ? ' current' : ''}`} onClick={() => onGo(s.path)} title={lineTitle(s.path)}>
                  {s.name}
                </button>
                <span className="row-actions">
                  <button className="icon-btn" onClick={() => setEditing({ kind: 'rename-shortcut', folderId: id, shortcutId: s.id })} title="Rename" aria-label={`Rename ${s.name}`}>✎</button>
                  <button className="icon-btn danger" onClick={() => void deleteShortcut(id, s.id)} title="Delete (your moves are not affected)" aria-label={`Delete ${s.name}`}>✕</button>
                </span>
              </li>
            ),
          )}
          {editing?.kind === 'new-shortcut' && editing.folderId === id ? (
            <li>
              <NameInput
                initial={formatLine(currentPath)}
                placeholder="Name this position"
                onSave={(name) => { void addShortcut(id, name, currentPath); stop() }}
                onCancel={stop}
              />
            </li>
          ) : editing?.kind === 'new-subfolder' && editing.folderId === id ? (
            <li>
              <NameInput
                initial=""
                placeholder="Folder name, e.g. Winawer"
                onSave={(name) => { void createFolder(repertoireId, name, currentPath, id); stop() }}
                onCancel={stop}
              />
            </li>
          ) : canAddTo(folder) && (
            <li className="add-row">
              <button className="add-shortcut" onClick={() => setEditing({ kind: 'new-shortcut', folderId: id })} title="Save the position on the board as a shortcut in this folder">
                + Save this position
              </button>
              <button className="add-shortcut" onClick={() => setEditing({ kind: 'new-subfolder', folderId: id })} title="Make a folder inside this one, starting at the position on the board">
                + Folder
              </button>
            </li>
          )}
        </ul>
      </div>
    )
  }

  return (
    <div className="lens-body shortcuts">
      {all.length === 0 && folders && !addingFolder && (
        <p className="muted">Make a folder for an opening (e.g. French): it opens at the position on the board when you make it. Save key positions in it, or folders for its lines. They let you jump there, and train just that part.</p>
      )}

      {current ? (
        <>
          <button className="add-shortcut all-folders" onClick={() => setPicked(null)} title="Show every top-level folder">
            ‹ All folders
          </button>
          {branch.map((f, i) => folderRow(f, i, f === current ? 'current' : 'branch'))}
          {contents(current, branch.length)}
        </>
      ) : (
        childFolders(all, undefined).map((f) => folderRow(f, 0, 'child'))
      )}

      {addingFolder && !owner && (
        <NameInput
          initial=""
          placeholder="Folder name, e.g. French"
          onSave={(name) => {
            void createFolder(repertoireId, name, currentPath)
            onAddingFolderChange(false)
          }}
          onCancel={() => onAddingFolderChange(false)}
        />
      )}
    </div>
  )
}
