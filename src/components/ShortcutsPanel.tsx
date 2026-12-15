import { useRef, useState, type KeyboardEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { formatLine } from '../lib/chess'
import {
  addShortcut,
  createFolder,
  db,
  deleteFolder,
  deleteShortcut,
  renameFolder,
  renameShortcut,
} from '../lib/db'
import { useStoredState } from '../lib/useStoredState'

interface Props {
  repertoireId: number
  /** Moves leading to the position on the board now. */
  currentPath: string[]
  onGo: (path: string[]) => void
}

/** What is being typed into right now: a new folder, a new shortcut, or a new name. */
type Editing =
  | { kind: 'new-folder' }
  | { kind: 'rename-folder'; folderId: number }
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

/**
 * Folders of shortcuts (e.g. "French" → Winawer, Advance…). Clicking a shortcut
 * jumps the board to that position.
 */
export function ShortcutsPanel({ repertoireId, currentPath, onGo }: Props) {
  const folders = useLiveQuery(
    () => db.folders.where('repertoireId').equals(repertoireId).sortBy('order'),
    [repertoireId],
  )
  const [closed, setClosed] = useStoredState<number[]>(`folders-closed-${repertoireId}`, [])
  const [editing, setEditing] = useState<Editing | null>(null)
  const stop = () => setEditing(null)
  const toggle = (id: number) => setClosed(closed.includes(id) ? closed.filter((c) => c !== id) : [...closed, id])

  return (
    <div className="shortcuts">
      <div className="shortcuts-head">
        <h3>Shortcuts</h3>
        <button className="icon" onClick={() => setEditing({ kind: 'new-folder' })} title="New folder">
          + Folder
        </button>
      </div>

      {folders?.length === 0 && editing?.kind !== 'new-folder' && (
        <p className="muted small">Make a folder for an opening (e.g. French), then save key positions in it.</p>
      )}

      {folders?.map((folder) => {
        const open = !closed.includes(folder.id!)
        const renaming = editing?.kind === 'rename-folder' && editing.folderId === folder.id
        return (
          <div className="folder" key={folder.id}>
            <div className="folder-row">
              {renaming ? (
                <NameInput
                  initial={folder.name}
                  placeholder="Folder name"
                  onSave={(name) => { void renameFolder(folder.id!, name); stop() }}
                  onCancel={stop}
                />
              ) : (
                <button className="folder-name" onClick={() => toggle(folder.id!)} title={open ? 'Close folder' : 'Open folder'}>
                  <span className="caret">{open ? '▾' : '▸'}</span>
                  {folder.name}
                  {!open && <span className="muted small"> ({folder.shortcuts.length})</span>}
                </button>
              )}
              <span className="row-actions">
                <button className="icon" onClick={() => setEditing({ kind: 'rename-folder', folderId: folder.id! })} title="Rename folder">✎</button>
                <button
                  className="icon danger"
                  title="Delete folder"
                  onClick={() => {
                    const n = folder.shortcuts.length
                    if (n === 0 || confirm(`Delete the folder "${folder.name}" and its ${n} shortcut${n === 1 ? '' : 's'}? Your moves are not affected.`)) {
                      void deleteFolder(folder.id!)
                    }
                  }}
                >
                  ✕
                </button>
              </span>
            </div>

            {open && (
              <ul className="shortcut-list">
                {folder.shortcuts.map((s) =>
                  editing?.kind === 'rename-shortcut' && editing.shortcutId === s.id ? (
                    <li key={s.id}>
                      <NameInput
                        initial={s.name}
                        placeholder="Shortcut name"
                        onSave={(name) => { void renameShortcut(folder.id!, s.id, name); stop() }}
                        onCancel={stop}
                      />
                    </li>
                  ) : (
                    <li key={s.id}>
                      <button
                        className={`shortcut${samePath(s.path, currentPath) ? ' current' : ''}`}
                        onClick={() => onGo(s.path)}
                        title={s.path.length ? formatLine(s.path) : 'Starting position'}
                      >
                        {s.name}
                      </button>
                      <span className="row-actions">
                        <button className="icon" onClick={() => setEditing({ kind: 'rename-shortcut', folderId: folder.id!, shortcutId: s.id })} title="Rename shortcut">✎</button>
                        <button className="icon danger" onClick={() => void deleteShortcut(folder.id!, s.id)} title="Delete shortcut (your moves are not affected)">✕</button>
                      </span>
                    </li>
                  ),
                )}
                <li>
                  {editing?.kind === 'new-shortcut' && editing.folderId === folder.id ? (
                    <NameInput
                      initial={formatLine(currentPath)}
                      placeholder="Name this position"
                      onSave={(name) => { void addShortcut(folder.id!, name, currentPath); stop() }}
                      onCancel={stop}
                    />
                  ) : (
                    <button
                      className="add-shortcut"
                      onClick={() => setEditing({ kind: 'new-shortcut', folderId: folder.id! })}
                      title="Save the position on the board as a shortcut in this folder"
                    >
                      + Save this position
                    </button>
                  )}
                </li>
              </ul>
            )}
          </div>
        )
      })}

      {editing?.kind === 'new-folder' && (
        <NameInput
          initial=""
          placeholder="Folder name, e.g. French"
          onSave={(name) => {
            void createFolder(repertoireId, name)
            stop()
          }}
          onCancel={stop}
        />
      )}
    </div>
  )
}
