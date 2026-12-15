import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './lib/db'
import { Home } from './pages/Home'
import { Builder } from './pages/Builder'
import { Drill } from './pages/Drill'
import { PageNav } from './components/PageNav'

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

  // The site name sits at the top of the menu column, left of the page.
  const siteMenu = (
    <div className="site-menu">
      <a href="#/" className="brand">♞ Opening Repertoire</a>
    </div>
  )

  return (
    <div className="app">
      <main>
        {(route.page === 'home' || repertoire === undefined) && (
          <div className="workspace with-menu menu-only">
            <aside className="menu-column">{siteMenu}</aside>
            {route.page === 'home' ? (
              <Home />
            ) : (
              <div className="panel empty-state">
                <p>That repertoire doesn't exist.</p>
                <a className="button" href="#/">Back to your repertoires</a>
              </div>
            )}
          </div>
        )}
        {route.page === 'build' && repertoire && (
          <Builder key={repertoire.id} repertoire={repertoire} nav={<>{siteMenu}<PageNav repertoire={repertoire} page="build" /></>} />
        )}
        {route.page === 'review' && repertoire && (
          <Drill key={`r${repertoire.id}`} repertoire={repertoire} mode="review" nav={<>{siteMenu}<PageNav repertoire={repertoire} page="review" /></>} />
        )}
        {route.page === 'drill' && repertoire && (
          <Drill key={`p${repertoire.id}`} repertoire={repertoire} mode="practice" nav={<>{siteMenu}<PageNav repertoire={repertoire} page="drill" /></>} />
        )}
      </main>
    </div>
  )
}
