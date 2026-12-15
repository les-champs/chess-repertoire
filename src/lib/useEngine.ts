import { useEffect, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { Engine, type EngineLine } from './engine'

/** Analyze `fen` with Stockfish while `enabled`. The engine starts on first use and stops when the page closes. */
export function useEngine(fen: string, enabled: boolean) {
  const engine = useRef<Engine | null>(null)
  const [result, setResult] = useState<{ fen: string; lines: EngineLine[] }>({ fen: '', lines: [] })
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) {
      engine.current?.stop()
      return
    }
    if (!engine.current) engine.current = new Engine(setError)
    if (new Chess(fen).isGameOver()) {
      engine.current.stop()
      return
    }
    void engine.current.analyze(fen, (lines) => setResult({ fen, lines }))
  }, [fen, enabled])

  useEffect(
    () => () => {
      engine.current?.terminate()
      engine.current = null
    },
    [],
  )

  return { lines: result.fen === fen ? result.lines : [], error }
}
