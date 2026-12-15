import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './lib/db'
import { Home } from './pages/Home'
import { Builder } from './pages/Builder'
import { Drill } from './pages/Drill'
import { BoardStylePicker } from './components/BoardStylePicker'

type Route = { page: 'home' } | { page: 'build' | 'drill' | 'review'; id: number }

function parseRoute(hash: string): Route {
  const m = hash.match(/^#\/(build|drill|review)\/(\d+)$/)
  return m ? { page: m[1] as 'build' | 'drill' | 'review', id: Number(m[2]) } : { page: 'home' }
}

function useRoute(): Route {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const onChange = () => setHash(location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return parseRoute(hash)
}

export default function App() {
  const route = useRoute()
  const repId = route.page === 'home' ? null : route.id
  // null = still loading, undefined = not found
  const repertoire = useLiveQuery(async () => (repId == null ? null : ((await db.repertoires.get(repId)) ?? undefined)), [repId], null)

  return (
    <div className="app">
      <header className="topbar">
        <a href="#/" className="brand">♞ Opening Repertoire</a>
        {route.page !== 'home' && repertoire && (
          <nav className="tabs">
            <span className="rep-name">{repertoire.name}</span>
            <a href={`#/build/${repertoire.id}`} className={route.page === 'build' ? 'active' : ''}>Build</a>
            <a href={`#/review/${repertoire.id}`} className={route.page === 'review' ? 'active' : ''}>Review</a>
            <a href={`#/drill/${repertoire.id}`} className={route.page === 'drill' ? 'active' : ''}>Practice</a>
          </nav>
        )}
        <BoardStylePicker />
      </header>
      <main>
        {route.page === 'home' && <Home />}
        {route.page !== 'home' && repertoire === undefined && (
          <div className="panel empty-state">
            <p>That repertoire doesn't exist.</p>
            <a className="button" href="#/">Back to your repertoires</a>
          </div>
        )}
        {route.page === 'build' && repertoire && <Builder key={repertoire.id} repertoire={repertoire} />}
        {route.page === 'review' && repertoire && <Drill key={`r${repertoire.id}`} repertoire={repertoire} mode="review" />}
        {route.page === 'drill' && repertoire && <Drill key={`p${repertoire.id}`} repertoire={repertoire} mode="practice" />}
      </main>
    </div>
  )
}
