import { useEffect, useState } from 'react'
import { ExplorerError, fetchExplorer, type ExplorerResult, type ExplorerSource } from './explorer'

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ok'; data: ExplorerResult }
  | { status: 'error'; error: ExplorerError }

/** Explorer stats for `fen`, fetched after a short pause so stepping through moves doesn't flood Lichess. */
export function useExplorer(source: ExplorerSource, fen: string, enabled: boolean, retryKey = 0) {
  const [state, setState] = useState<{ key: string; value: State }>({ key: '', value: { status: 'idle' } })
  const key = `${source}|${fen}|${retryKey}`

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setState({ key, value: { status: 'loading' } })
      fetchExplorer(source, fen, controller.signal).then(
        (data) => setState({ key, value: { status: 'ok', data } }),
        (e: Error) => {
          if (e.name === 'AbortError') return
          const error = e instanceof ExplorerError ? e : new ExplorerError(e.message, 'network')
          setState({ key, value: { status: 'error', error } })
        },
      )
    }, 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [key, source, fen, enabled])

  return state.key === key ? state.value : ({ status: 'loading' } as State)
}
