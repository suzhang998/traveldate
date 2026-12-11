import { useState, type FormEvent } from 'react'
import { useStore } from '../lib/store'
import { searchPlaces, type PlaceHit } from '../lib/geo'
import { Connections } from '../components/connections'
import { AiSettings } from '../components/aisettings'
import { EventsSettings } from '../components/eventsettings'

export function SettingsPage() {
  const { settings, saveSettings, signOut, say, mode, user } = useStore()
  const [a, setA] = useState(settings.name_a)
  const [b, setB] = useState(settings.name_b)
  const [since, setSince] = useState(settings.together_since ?? '')
  const [home, setHome] = useState({ place: settings.home_place, lat: settings.home_lat, lng: settings.home_lng })
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<PlaceHit[] | null>(null)
  const [error, setError] = useState('')

  const search = async () => {
    if (!query.trim()) return
    setError('')
    try {
      setHits(await searchPlaces(query.trim()))
    } catch {
      setError('Place search isn’t reachable right now. Try again in a moment.')
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await saveSettings({
        name_a: a.trim() || 'Saura',
        name_b: b.trim() || 'Sabrina',
        together_since: since || null,
        special_dates: settings.special_dates,
        home_place: home.place,
        home_lat: home.lat,
        home_lng: home.lng,
      })
      say('Settings saved')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.')
    }
  }

  return (
    <div className="page settings">
      <header className="page-head">
        <h1>Settings</h1>
      </header>

      <form className="form settings-form" onSubmit={submit}>
        <div className="row">
          <label className="field">
            <span>First name</span>
            <input value={a} onChange={(e) => setA(e.target.value)} maxLength={30} />
          </label>
          <label className="field">
            <span>Second name</span>
            <input value={b} onChange={(e) => setB(e.target.value)} maxLength={30} />
          </label>
        </div>

        <label className="field">
          <span>Together since</span>
          <input type="date" value={since} onChange={(e) => setSince(e.target.value)} />
        </label>
        <p className="field-help">Shown as a day count on the dashboard, and counted down to as your anniversary. Birthdays and other dates are added from the dashboard.</p>

        <div className="field">
          <span>Home base</span>
          <div className="row">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  search()
                }
              }}
              placeholder="Search for your city"
            />
            <button type="button" className="btn btn-quiet" onClick={search}>
              Search
            </button>
          </div>
          {hits && (
            <ul className="hits">
              {hits.length === 0 && <li className="muted">Nothing found.</li>}
              {hits.map((hit, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => {
                      setHome({ place: hit.name, lat: hit.lat, lng: hit.lng })
                      setHits(null)
                      setQuery('')
                    }}
                  >
                    <strong>{hit.name}</strong>
                    <span>{[hit.region, hit.country].filter(Boolean).join(', ')}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className={`pinned ${home.lat != null ? 'is-set' : ''}`}>
            {home.lat != null ? `Home is ${home.place}.` : 'No home base set.'}{' '}
            {home.lat != null && (
              <button type="button" className="link-btn" onClick={() => setHome({ place: '', lat: null, lng: null })}>
                Clear it
              </button>
            )}
          </p>
        </div>
        <p className="field-help">With a home base, distances in the year in review count each trip there and back, and the map shows a small house.</p>

        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="form-foot">
          <button type="submit" className="btn">
            Save settings
          </button>
        </footer>
      </form>

      <section className="settings-account">
        <h2>Account</h2>
        {mode === 'demo' ? (
          <p>
            This is demo mode: sample content, no sign-in, and changes are forgotten when the page reloads. Connect Supabase (see the README) to make it yours.
          </p>
        ) : (
          <>
            <p>Signed in as {user?.email}.</p>
            <button type="button" className="btn btn-quiet" onClick={() => signOut()}>
              Sign out
            </button>
          </>
        )}
      </section>

      <AiSettings />
      <EventsSettings />
      <Connections />
    </div>
  )
}
