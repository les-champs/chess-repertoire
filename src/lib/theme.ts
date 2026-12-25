import { readLocal, writeLocal } from './local'

/** Dark unless you chose light. index.html reads the same setting before the first paint. */
export const isLight = () => readLocal<boolean>('light', false)

export function setLight(light: boolean) {
  writeLocal('light', light)
  document.documentElement.classList.toggle('light', light)
}
