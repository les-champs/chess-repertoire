import { useState } from 'react'
import { readLocal, writeLocal } from './local'

/** Like useState, but remembered in this browser (for settings such as which panels are open). */
export function useStoredState<T>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => readLocal(key, initial))
  const set = (v: T) => {
    setValue(v)
    writeLocal(key, v)
  }
  return [value, set]
}
