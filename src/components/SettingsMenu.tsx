import { useEffect, useState } from 'react'
import { backupOverdue, downloadBackup, formatAgo, isPersisted, lastBackup, requestPersist } from '../lib/backup'
import { send } from '../lib/bus'
import { getToken, setToken } from '../lib/explorer'
import { isLight, setLight } from '../lib/theme'

/** Backup, storage and other settings, behind the gear. */
export function SettingsMenu({ hasData, onDone }: { hasData: boolean; onDone: () => void }) {
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const [, setTick] = useState(0)
  const [light, setLightState] = useState(isLight)
  const [token, setTokenState] = useState(() => !!getToken())
  useEffect(() => {
    void isPersisted().then(setPersisted)
  }, [])
  const overdue = backupOverdue(hasData)

  return (
    <div className="settings">
      <div className="set-row">
        <span>Look</span>
        <span className="joined" role="group" aria-label="Look">
          {[false, true].map((l) => (
            <button key={String(l)} className={`key${light === l ? ' on' : ''}`} aria-pressed={light === l} onClick={() => { setLight(l); setLightState(l) }}>{l ? 'Light' : 'Dark'}</button>
          ))}
        </span>
      </div>
      <div className="pop-sep" />
      <div className="pop-label">Backup</div>
      <p className="set-line">
        {overdue && <i className="amber-dot" />}
        Last backup {formatAgo(lastBackup())}
      </p>
      <div className="set-buttons">
        <button
          className="key"
          onClick={async () => {
            await downloadBackup()
            setTick((t) => t + 1)
          }}
        >
          Export
        </button>
        <button className="key" onClick={() => { onDone(); send({ type: 'restore' }) }}>Restore…</button>
      </div>
      <div className="pop-sep" />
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
        Keyboard shortcuts
      </button>
    </div>
  )
}
