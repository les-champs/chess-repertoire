import { useRef, useState, type RefObject } from 'react'
import type { Repertoire } from '../lib/db'
import { backupOverdue } from '../lib/backup'
import { send, useCommands } from '../lib/bus'
import { href, type Page } from '../lib/nav'
import type { Summary } from '../lib/useSummaries'
import { Icon } from './Icon'
import { Popover } from './Popover'
import { RepSwitcher } from './RepSwitcher'
import { SettingsMenu } from './SettingsMenu'

interface Props {
  repertoires: Repertoire[]
  summaries?: Map<number, Summary>
  current?: Repertoire
  page: Page
}

type Open = { what: 'switcher'; anchor: RefObject<HTMLElement | null>; startWithNew?: boolean } | { what: 'settings'; anchor: RefObject<HTMLElement | null> } | null

/**
 * The thin icon rail left of the board (desktop), or a top bar and a tab bar
 * (phones). The circle is the current repertoire: click it to switch.
 */
export function Rail({ repertoires, summaries, current, page }: Props) {
  const [open, setOpen] = useState<Open>(null)
  const avatar = useRef<HTMLButtonElement>(null)
  const topAvatar = useRef<HTMLButtonElement>(null)
  const gear = useRef<HTMLButtonElement>(null)
  const tabGear = useRef<HTMLButtonElement>(null)
  const due = current ? summaries?.get(current.id!)?.status.due ?? 0 : 0
  const hasData = [...(summaries?.values() ?? [])].some((s) => s.moves > 0)
  const overdue = backupOverdue(hasData)
  const isPhone = () => window.matchMedia('(max-width: 860px)').matches
  const close = () => setOpen(null)

  const toggle = (what: 'switcher' | 'settings', anchor: RefObject<HTMLElement | null>) =>
    setOpen((o) => (o?.what === what ? null : { what, anchor }))

  useCommands((c) => {
    if (c.type === 'switcher') setOpen({ what: 'switcher', anchor: isPhone() ? topAvatar : avatar, startWithNew: c.newRepertoire })
    if (c.type === 'settings') setOpen({ what: 'settings', anchor: isPhone() ? tabGear : gear })
  })

  const avatarButton = (ref: RefObject<HTMLButtonElement | null>, withName: boolean) => (
    <button
      ref={ref}
      className={`avatar-btn${withName ? ' named' : ''}`}
      onClick={() => toggle('switcher', ref)}
      aria-label={`Repertoire: ${current?.name ?? 'none'}. Switch repertoire`}
      aria-expanded={open?.what === 'switcher'}
      title={current?.name}
    >
      <span className={`avatar ${current?.color ?? 'none'}`} />
      {withName && <span className="avatar-name">{current?.name ?? 'Repertoires'}</span>}
      {withName && <Icon name="chevron" size={16} />}
    </button>
  )

  return (
    <>
      <nav className="rail" aria-label="Main">
        {avatarButton(avatar, false)}
        {current && (
          <>
            <a className={`rail-item${page === 'build' ? ' on' : ''}`} href={href('build', current.id!)} title="Build (B)" aria-label="Build">
              <Icon name="build" size={22} />
            </a>
            <a className={`rail-item${page === 'train' ? ' on' : ''}`} href={href('train', current.id!)} title="Train (T)" aria-label={`Train${due ? `, ${due} due` : ''}`}>
              <Icon name="train" size={22} />
              {due > 0 && <span className="count">{due}</span>}
            </a>
          </>
        )}
        <div className="rail-low">
          <button className="rail-item" onClick={() => send({ type: 'palette' })} title="Search and commands (⌘K)" aria-label="Search and commands">
            <Icon name="search" size={22} />
          </button>
          <button ref={gear} className="rail-item" onClick={() => toggle('settings', gear)} title="Settings" aria-label={`Settings${overdue ? ', backup overdue' : ''}`}>
            <Icon name="settings" size={22} />
            {overdue && <i className="amber-dot corner" />}
          </button>
        </div>
      </nav>

      <header className="topbar">
        {avatarButton(topAvatar, true)}
        <button className="icon-btn" onClick={() => send({ type: 'palette' })} aria-label="Search and commands">
          <Icon name="search" size={22} />
        </button>
      </header>

      {current && (
        <nav className="tabbar" aria-label="Pages">
          <a className={page === 'build' ? 'on' : ''} href={href('build', current.id!)}><Icon name="build" size={22} />Build</a>
          <a className={page === 'train' ? 'on' : ''} href={href('train', current.id!)}>
            <Icon name="train" size={22} />Train{due > 0 ? ` · ${due}` : ''}
          </a>
          <button ref={tabGear} onClick={() => toggle('settings', tabGear)}>
            <Icon name="settings" size={22} />Settings{overdue && <i className="amber-dot corner" />}
          </button>
        </nav>
      )}

      {open?.what === 'switcher' && (
        <Popover anchor={open.anchor} onClose={close} label="Repertoires" className="wide">
          <RepSwitcher repertoires={repertoires} summaries={summaries} current={current} page={page} startWithNew={open.startWithNew} onDone={close} />
        </Popover>
      )}
      {open?.what === 'settings' && (
        <Popover anchor={open.anchor} onClose={close} label="Settings">
          <SettingsMenu hasData={hasData} onDone={close} />
        </Popover>
      )}
    </>
  )
}
