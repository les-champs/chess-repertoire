import { useEffect, useRef } from 'react'

/**
 * App-wide commands, e.g. from the command bar or a keyboard shortcut to the
 * page that handles them.
 */
export type Command =
  | { type: 'palette' }
  | { type: 'settings' }
  | { type: 'new' }
  | { type: 'shortcuts' }
  | { type: 'export' }
  | { type: 'restore' }
  | { type: 'import' }
  | { type: 'engine' }
  | { type: 'games' }
  | { type: 'new-repertoire'; color: 'white' | 'black' }
  | { type: 'flip' }
  | { type: 'drill-here' }
  | { type: 'goto'; repertoireId: number; path: string[]; opening?: number }

const EVENT = 'app-command'

export function send(command: Command) {
  window.dispatchEvent(new CustomEvent<Command>(EVENT, { detail: command }))
}

/** Listen for commands while the component is on screen. */
export function useCommands(handler: (command: Command) => void) {
  const ref = useRef(handler)
  useEffect(() => {
    ref.current = handler
  })
  useEffect(() => {
    const on = (e: Event) => ref.current((e as CustomEvent<Command>).detail)
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])
}
