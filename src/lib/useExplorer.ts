import { useEffect, useState } from 'react'
import { cachedExplorer, ExplorerError, fetchExplorer, type ExplorerResult, type ExplorerSource } from './explorer'

type State =
  | { status: 'idle' }
  | { status: 'loading'; previous?: ExplorerResult }
  | { status: 'ok'; data: ExplorerResult }
  | { status: 'error'; error: ExplorerError }

/** Explorer stats for `fen`, fetched after a short pause so stepping through moves doesn't flood Lichess. */
export function useExplorer(source: ExplorerSource, fen: string, enabled: boolean, retryKey = 0) {
  const [state, setState] = useState<{ key: string; value: State; last?: ExplorerResult }>({
    key: '',
    value: { status: 'idle' },
  })
  const key = `${source}|${fen}|${retryKey}`

  const known = cachedExplorer(source, fen)

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      if (!known) setState((s) => ({ key, value: { status: 'loading', previous: s.last }, last: s.last }))
      fetchExplorer(source, fen, controller.signal).then(
        (data) => setState({ key, value: { status: 'ok', data }, last: data }),
        (e: Error) => {
          if (e.name === 'AbortError') return
          const error = e instanceof ExplorerError ? e : new ExplorerError(e.message, 'network')
          setState((s) => ({ key, value: { status: 'error', error }, last: s.last }))
        },
      )
    }, known ? 0 : 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [key, source, fen, enabled, known])

  if (known) return { status: 'ok', data: known } as State
  // While the next position loads, keep the last results on screen (dimmed) so the panel doesn't jump.
  return state.key === key ? state.value : ({ status: 'loading', previous: state.last } as State)
}
