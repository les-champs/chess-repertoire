import type { Repertoire } from '../lib/db'

export type RepPage = 'build' | 'review' | 'drill'

const PAGES: { page: RepPage; label: string }[] = [
  { page: 'build', label: 'Build' },
  { page: 'review', label: 'Review' },
  { page: 'drill', label: 'Practice' },
]

/** The Build / Review / Practice menu, shown to the left of the board. */
export function PageNav({ repertoire, page }: { repertoire: Repertoire; page: RepPage }) {
  return (
    <nav className="tabs page-nav">
      <span className="rep-name">{repertoire.name}</span>
      {PAGES.map((p) => (
        <a key={p.page} href={`#/${p.page}/${repertoire.id}`} className={page === p.page ? 'active' : ''}>
          {p.label}
        </a>
      ))}
    </nav>
  )
}
