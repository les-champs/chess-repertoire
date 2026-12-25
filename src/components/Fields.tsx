import { useEffect, useRef, useState } from 'react'
import { setComment } from '../lib/db'
import type { MoveEdge } from '../lib/tree'
import { pushUndo } from '../lib/undo'

/** A name you can type over. Enter or leaving it saves, Escape puts the old one back. */
export function NameField({ value, onSave, onLeave, className, placeholder, label, focused }: {
  value: string
  onSave: (name: string) => void
  onLeave?: () => void
  className: string
  placeholder: string
  label: string
  /** Start typing right away. */
  focused?: boolean
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(value)
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setText(value)
  }
  useEffect(() => {
    if (!focused) return
    ref.current?.focus()
    ref.current?.select()
  }, [focused])
  const cancelled = useRef(false)
  return (
    <input
      ref={ref}
      type="text"
      className={className}
      value={text}
      placeholder={placeholder}
      aria-label={label}
      title={text}
      spellCheck={false}
      autoComplete="off"
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return
        cancelled.current = e.key === 'Escape'
        e.stopPropagation()
        e.preventDefault()
        e.currentTarget.blur()
      }}
      onBlur={() => {
        if (cancelled.current) setText(value)
        else if (text.trim() !== value) onSave(text.trim())
        cancelled.current = false
        onLeave?.()
      }}
    />
  )
}

/** The note on a move: saves itself while you type. */
export function NoteField({ edge, focused }: { edge: MoveEdge; focused?: boolean }) {
  const [text, setText] = useState(edge.comment ?? '')
  const ref = useRef<HTMLTextAreaElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latest = useRef(text)
  // How the note was when you came to it: that is what Undo goes back to.
  const first = useRef(edge.comment ?? '')
  const saved = useRef(edge.comment ?? '')
  // Changed from outside (Undo): show that, unless it's just our own typing coming back.
  const stored = edge.comment ?? ''
  useEffect(() => {
    if (stored === saved.current || document.activeElement === ref.current) return
    saved.current = first.current = latest.current = stored
    setText(stored)
  }, [stored])
  const save = () => {
    clearTimeout(timer.current)
    if (saved.current === latest.current.trim()) return
    saved.current = latest.current.trim()
    void setComment(edge.id!, latest.current)
  }
  const leave = () => {
    save()
    const was = first.current
    if (was === saved.current) return
    first.current = saved.current
    pushUndo(() => setComment(edge.id!, was))
  }
  const done = useRef(leave)
  useEffect(() => {
    done.current = leave
  })
  // Save on leaving the move or the page, too.
  useEffect(() => {
    const onHide = () => done.current()
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      onHide()
    }
  }, [])
  useEffect(() => {
    if (focused) ref.current?.focus()
  }, [focused])
  // As tall as what is written in it.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = '0'
    el.style.height = `${el.scrollHeight}px`
  }, [text])
  return (
    <textarea
      ref={ref}
      className="note"
      rows={1}
      value={text}
      placeholder="Note"
      aria-label={`Note on ${edge.san}`}
      onChange={(e) => {
        setText(e.target.value)
        latest.current = e.target.value
        clearTimeout(timer.current)
        timer.current = setTimeout(save, 600)
      }}
      onBlur={leave}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        e.currentTarget.blur()
      }}
    />
  )
}
