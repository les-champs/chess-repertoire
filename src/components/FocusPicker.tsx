import type { Folder } from '../lib/db'
import { formatLine } from '../lib/chess'
import type { Focus } from '../lib/focus'
import { useStoredState } from '../lib/useStoredState'

interface Props {
  repertoireId: number
  folders: Folder[]
  focus: Focus
  onChange: (focus: Focus) => void
}

/**
 * Choose what Practice / Review drills: all lines, a whole folder, or one
 * shortcut. Folders are made on the Build page.
 */
export function FocusPicker({ repertoireId, folders, focus, onChange }: Props) {
  // Shares which folders are closed with the Build page.
  const [closed, setClosed] = useStoredState<number[]>(`folders-closed-${repertoireId}`, [])
  const toggle = (id: number) => setClosed(closed.includes(id) ? closed.filter((c) => c !== id) : [...closed, id])

  return (
    <div className="shortcuts focus-picker">
      <div className="shortcuts-head">
        <h3>Drill</h3>
      </div>
      <button className={`shortcut all-lines${!focus ? ' current' : ''}`} onClick={() => onChange(null)}>
        All lines
      </button>

      {folders.length === 0 && (
        <p className="muted small">
          To drill one opening, make folders of shortcuts on the <a href={`#/build/${repertoireId}`}>Build</a> page.
        </p>
      )}

      {folders.map((folder) => {
        const open = !closed.includes(folder.id!)
        const folderPicked = !!focus && focus.folderId === folder.id && !focus.shortcutId
        return (
          <div className="folder" key={folder.id}>
            <div className="folder-row">
              <button className="icon caret-button" onClick={() => toggle(folder.id!)} title={open ? 'Close folder' : 'Open folder'}>
                {open ? '▾' : '▸'}
              </button>
              <button
                className={`folder-name${folderPicked ? ' current' : ''}`}
                onClick={() => onChange({ folderId: folder.id! })}
                title={`Drill every position in ${folder.name}`}
                disabled={folder.shortcuts.length === 0}
              >
                {folder.name}
                <span className="muted small"> ({folder.shortcuts.length})</span>
              </button>
            </div>
            {open && folder.shortcuts.length > 0 && (
              <ul className="shortcut-list">
                {folder.shortcuts.map((s) => (
                  <li key={s.id}>
                    <button
                      className={`shortcut${focus?.shortcutId === s.id ? ' current' : ''}`}
                      onClick={() => onChange({ folderId: folder.id!, shortcutId: s.id })}
                      title={s.path.length ? formatLine(s.path) : 'Starting position'}
                    >
                      {s.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      })}
    </div>
  )
}
