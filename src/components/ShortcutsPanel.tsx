import { useRef, useState, type KeyboardEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { formatLine } from '../lib/chess'
import {
  addShortcut,
  childFolders,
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
import { useStoredState } from '../lib/useStoredState'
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
 * folders of their own. Clicking a folder or a shortcut jumps the board there.
 */
export function ShortcutsPanel({ repertoireId, currentPath, onGo, addingFolder, onAddingFolderChange }: Props) {
  const folders = useLiveQuery(
    () => db.folders.where('repertoireId').equals(repertoireId).sortBy('order'),
    [repertoireId],
  )
  const [closed, setClosed] = useStoredState<number[]>(`folders-closed-${repertoireId}`, [])
  const [editing, setEditing] = useState<Editing | null>(null)
  const stop = () => setEditing(null)
  const toggle = (id: number) => setClosed(closed.includes(id) ? closed.filter((c) => c !== id) : [...closed, id])
  const open = (id: number) => closed.includes(id) && setClosed(closed.filter((c) => c !== id))
  // A position inside a folder's line can only be saved into that folder (the deepest one).
  // Elsewhere, only folders without a starting position take it.
  const owner = folderAt(folders ?? [], currentPath)
  const canAddTo = (f: Folder) => (owner ? owner.id === f.id : !f.path)

  const renderFolder = (folder: Folder) => {
    const id = folder.id!
    const isOpen = !closed.includes(id)
    const renaming = editing?.kind === 'rename-folder' && editing.folderId === id
    const children = childFolders(folders ?? [], id)
    const home = folder.path
    const atHome = !!home && samePath(home, currentPath)
    return (
      <div className="folder" key={id}>
        <div className="folder-row">
          <button className="caret" onClick={() => toggle(id)} aria-label={isOpen ? `Close ${folder.name}` : `Open ${folder.name}`} aria-expanded={isOpen}>
            {isOpen ? '▾' : '▸'}
          </button>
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
              onClick={() => {
                if (home) { onGo(home); open(id) } else toggle(id)
              }}
              title={home ? lineTitle(home) : isOpen ? 'Close folder' : 'Open folder'}
            >
              {folder.name}
              {!isOpen && <span className="muted"> ({children.length + folder.shortcuts.length})</span>}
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

        {isOpen && (
          <div className="folder-body">
            {children.map(renderFolder)}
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
                  <button
                    className="add-shortcut"
                    onClick={() => setEditing({ kind: 'new-shortcut', folderId: id })}
                    title="Save the position on the board as a shortcut in this folder"
                  >
                    + Save this position
                  </button>
                  <button
                    className="add-shortcut"
                    onClick={() => setEditing({ kind: 'new-subfolder', folderId: id })}
                    title="Make a folder inside this one, starting at the position on the board"
                  >
                    + Folder
                  </button>
                </li>
              )}
            </ul>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="lens-body shortcuts">
      {folders?.length === 0 && !addingFolder && (
        <p className="muted">Make a folder for an opening (e.g. French): it opens at the position on the board when you make it. Save key positions in it, or folders for its lines. They let you jump there, and train just that part.</p>
      )}

      {childFolders(folders ?? [], undefined).map(renderFolder)}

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
