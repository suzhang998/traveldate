import { useStore } from './lib/store'
import { useRoute } from './lib/router'
import { Icon, Link } from './components/ui'
import { CalendarHost } from './components/calendar'
import { Home } from './pages/Home'
import { MapPage } from './pages/MapPage'
import { MomentDetail, Moments } from './pages/Moments'
import { HowWeMet } from './pages/HowWeMet'
import { TodayPage } from './pages/Today'
import { PlannerPage } from './pages/Planner'
import { JournalPage } from './pages/Journal'
import { Review } from './pages/Review'
import { SettingsPage } from './pages/Settings'
import { Login } from './pages/Login'

const TABS = [
  { to: '', label: 'Dashboard', icon: 'home' },
  { to: 'today', label: 'Special today', icon: 'star' },
  { to: 'map', label: 'Map', icon: 'globe' },
  { to: 'moments', label: 'Trips', icon: 'plane' },
  { to: 'plan', label: 'Planner', icon: 'calendar' },
  { to: 'met', label: 'How we met', icon: 'chat' },
  { to: 'journal', label: 'Journal', icon: 'book' },
  { to: 'review', label: 'Year in review', icon: 'play' },
]

export function App() {
  const { status, error, settings, mode, toast, toastAction, dismissToast, reload } = useStore()
  const route = useRoute()
  const section = route[0] ?? ''

  if (status === 'loading') {
    return (
      <main className="splash" aria-busy="true">
        <p className="names names-small">
          Saura <span className="amp">&amp;</span> Sabrina
        </p>
      </main>
    )
  }
  if (status === 'signed-out') return <Login />
  if (status === 'error') {
    return (
      <main className="splash">
        <div className="empty">
          <p>The site couldn’t load your data: {error}</p>
          <button type="button" className="btn" onClick={() => reload()}>
            Try again
          </button>
        </div>
      </main>
    )
  }

  let page
  if (section === 'map') page = <MapPage />
  else if (section === 'moments') page = route[1] ? <MomentDetail id={route[1]} cityId={route[2]} key={route[1]} /> : <Moments />
  else if (section === 'plan') page = <PlannerPage />
  else if (section === 'today') page = <TodayPage />
  else if (section === 'met') page = <HowWeMet />
  else if (section === 'journal') page = <JournalPage id={route[1]} />
  else if (section === 'review') page = <Review />
  else if (section === 'settings') page = <SettingsPage />
  else page = <Home />

  return (
    <div className={`app section-${section || 'home'}`}>
      <header className="nav">
        <Link to="" className="wordmark" label="Home">
          {settings.name_a} <em>&amp;</em> {settings.name_b}
        </Link>
        <nav className="nav-links" aria-label="Sections">
          {TABS.map((t) => (
            <Link key={t.to} to={t.to} className={section === t.to ? 'is-current' : ''}>
              {t.label}
            </Link>
          ))}
        </nav>
        <Link to="settings" className={`icon-btn nav-settings ${section === 'settings' ? 'is-current' : ''}`} label="Settings">
          <Icon name="gear" />
        </Link>
      </header>

      {mode === 'demo' && (
        <p className="demo-note">
          Demo mode with sample content. Anything you add is forgotten on reload.
        </p>
      )}

      <main>{page}</main>

      <nav className="tabbar" aria-label="Sections">
        {TABS.map((t) => (
          <Link key={t.to} to={t.to} className={section === t.to ? 'is-current' : ''}>
            <Icon name={t.icon} size={22} />
            <span>{t.label === 'Year in review' ? 'Review' : t.label === 'How we met' ? 'Met' : t.label === 'Dashboard' ? 'Home' : t.label === 'Special today' ? 'Today' : t.label}</span>
          </Link>
        ))}
      </nav>

      <CalendarHost />
      {toast && (
        <div className={`toast ${toastAction ? 'has-action' : ''}`} role="status">
          {toast}
          {toastAction && (
            <button
              type="button"
              onClick={() => {
                dismissToast()
                toastAction.run()
              }}
            >
              {toastAction.label}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
