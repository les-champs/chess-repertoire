import { useRef, useState } from 'react'
import { mergeMoves, type MergeResult } from '../lib/db'
import { pgnToEdges } from '../lib/pgn'

interface Props {
  repertoireId: number
}

const MAX_WARNINGS_SHOWN = 5

export function ImportPanel({ repertoireId }: Props) {
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<{ games: number; result: MergeResult; warnings: string[] } | null>(null)
  const [showAllWarnings, setShowAllWarnings] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const run = async (pgn: string) => {
    setBusy(true)
    setShowAllWarnings(false)
    try {
      const { edges, games, warnings } = pgnToEdges(pgn, repertoireId)
      const result = await mergeMoves(repertoireId, edges)
      setOutcome({ games, result, warnings })
      if (result.added > 0) {
        setText('')
        setFileName(null)
      }
    } finally {
      setBusy(false)
    }
  }

  const readFile = async (file: File) => {
    setFileName(file.name)
    setText(await file.text())
    setOutcome(null)
  }

  const warnings = outcome?.warnings ?? []
  const shownWarnings = showAllWarnings ? warnings : warnings.slice(0, MAX_WARNINGS_SHOWN)

  return (
    <div className="import-panel">
      <p className="muted">
        Paste a PGN or choose a .pgn file, for example a Lichess study export. Side lines and comments are
        included. Moves you already have are kept, and your notes are never overwritten.
      </p>
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setFileName(null)
          setOutcome(null)
        }}
        placeholder={'1. e4 c6 2. d4 d5 (2... g6) 3. e5 Bf5 *'}
        rows={5}
        spellCheck={false}
      />
      <div className="button-row">
        <button className="key lamp" disabled={!text.trim() || busy} onClick={() => run(text)}>
          {busy ? 'Importing…' : 'Import'}
        </button>
        <button className="key" onClick={() => fileInput.current?.click()}>Choose file…</button>
        {fileName && <span className="muted small">{fileName}</span>}
        <input
          ref={fileInput}
          type="file"
          accept=".pgn,application/x-chess-pgn,text/plain"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void readFile(f)
            e.target.value = ''
          }}
        />
      </div>

      {outcome && (
        <div className={`notice ${outcome.result.added > 0 || !warnings.length ? 'good' : 'bad'}`}>
          <p>
            {outcome.result.added > 0
              ? `Added ${outcome.result.added} new move${outcome.result.added === 1 ? '' : 's'}`
              : 'No new moves'}
            {' from '}
            {outcome.games} game{outcome.games === 1 ? '' : 's'}.
            {outcome.result.alreadyThere > 0 && ` ${outcome.result.alreadyThere} ${outcome.result.alreadyThere === 1 ? 'was' : 'were'} already in your repertoire.`}
            {outcome.result.notesAdded > 0 &&
              ` Added notes to ${outcome.result.notesAdded} existing move${outcome.result.notesAdded === 1 ? '' : 's'}.`}
            {outcome.result.marksAdded > 0 &&
              ` Marked ${outcome.result.marksAdded} existing move${outcome.result.marksAdded === 1 ? '' : 's'} as inaccuracies/mistakes.`}
          </p>
          {warnings.length > 0 && (
            <ul className="warnings">
              {shownWarnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
              {warnings.length > MAX_WARNINGS_SHOWN && !showAllWarnings && (
                <li>
                  <button className="link" onClick={() => setShowAllWarnings(true)}>
                    Show {warnings.length - MAX_WARNINGS_SHOWN} more
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
