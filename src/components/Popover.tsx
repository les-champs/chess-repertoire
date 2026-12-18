import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'

interface Props {
  /** The button it opens from; it appears beside it (or as a sheet at the bottom on phones). */
  anchor: RefObject<HTMLElement | null>
  onClose: () => void
  children: ReactNode
  label: string
  className?: string
}

/** A floating menu. Closes on Escape or a click outside. */
export function Popover({ anchor, onClose, children, label, className = '' }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  useLayoutEffect(() => {
    const a = anchor.current?.getBoundingClientRect()
    const h = ref.current?.offsetHeight ?? 0
    const w = ref.current?.offsetWidth ?? 0
    if (!a) return
    const clampTop = (t: number) => Math.max(8, Math.min(t, window.innerHeight - h - 8))
    // To the right of the button, top-aligned, kept inside the window;
    // below it, right-aligned, when there is no room on the right.
    if (a.right + 10 + w <= window.innerWidth - 8) setPos({ left: a.right + 10, top: clampTop(a.top - 6) })
    else setPos({ left: Math.max(8, a.right - w), top: clampTop(a.bottom + 6) })
  }, [anchor])

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (ref.current?.contains(t) || anchor.current?.contains(t)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [anchor, onClose])

  return (
    <div
      ref={ref}
      className={`popover ${className}`}
      role="dialog"
      aria-label={label}
      style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden' }}
    >
      {children}
    </div>
  )
}
