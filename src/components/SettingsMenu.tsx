import { useEffect, useState } from 'react'
import { backupOverdue, downloadBackup, formatAgo, isPersisted, lastBackup, requestPersist } from '../lib/backup'
import { send } from '../lib/bus'
import { getToken, setToken } from '../lib/explorer'

/** Backup, storage and other settings, behind the gear. */
export function SettingsMenu({ hasData, onDone }: { hasData: boolean; onDone: () => void }) {
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const [, setTick] = useState(0)
  const [token, setTokenState] = useState(() => !!getToken())
  useEffect(() => {
    void isPersisted().then(setPersisted)
  }, [])
  const overdue = backupOverdue(hasData)

  return (
    <div className="settings">
      <div className="pop-label">Backup</div>
      <p className="set-line">
        {overdue && <i className="amber-dot" />}
        Last backup {formatAgo(lastBackup())}
      </p>
      <div className="set-buttons">
        <button
          onClick={async () => {
            await downloadBackup()
            setTick((t) => t + 1)
          }}
        >
          Export
        </button>
        <button onClick={() => { onDone(); send({ type: 'restore' }) }}>Restore…</button>
      </div>
      <p className="set-hint">Your moves are saved only in this browser. A backup file keeps them safe and moves them to another device.</p>
      <div className="pop-sep" />
      <div className="pop-label">This device</div>
      <div className="set-row">
        <span>Keep my data permanently</span>
        {persisted ? (
          <span className="muted">On</span>
        ) : (
          <button className="link" onClick={async () => setPersisted(await requestPersist())}>
            {persisted === false ? 'Turn on' : '…'}
          </button>
        )}
      </div>
      {token && (
        <div className="set-row">
          <span>Lichess games token</span>
          <button className="link" onClick={() => { setToken(null); setTokenState(false) }}>Remove</button>
        </div>
      )}
      <div className="pop-sep" />
      <button className="pop-action" onClick={() => { onDone(); send({ type: 'shortcuts' }) }}>
        Keyboard shortcuts <kbd>?</kbd>
      </button>
    </div>
  )
}
