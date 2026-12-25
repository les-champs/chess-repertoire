/** Is the key press meant for a text box or a menu? */
export function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null
  return !!t && (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t.isContentEditable)
}

/** Is a menu or window open? It has the keyboard then. */
export const isCovered = () => !!document.querySelector('.popover, .backdrop')
