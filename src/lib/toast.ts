import { useSyncExternalStore } from 'react'

/** Short messages at the bottom of the screen, optionally with an Undo button. */
export interface Toast {
  id: number
  text: string
  action?: { label: string; run: () => void }
}

let toasts: Toast[] = []
let nextId = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function dismissToast(id: number) {
  toasts = toasts.filter((t) => t.id !== id)
  emit()
}

export function showToast(text: string, action?: Toast['action'], ms = 8000) {
  const id = nextId++
  // One at a time keeps the screen quiet; a new message replaces the old one.
  toasts = [{ id, text, action }]
  emit()
  setTimeout(() => dismissToast(id), ms)
}

export function useToasts(): Toast[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => toasts,
  )
}
