import { useEffect, useMemo, useState } from 'react'
import { EVENT_KINDS, EventsError, SPECIAL_KINDS, eventsNear, findSpecials, holidaysNear, keptSpecials, whereAmI, whereToday, type EventKind, type Holiday, type LocalEvent, type Special, type SpecialDay, type Spot } from '../lib/around'
import { AiError } from '../lib/ai'
import { mergePlaces } from '../lib/aiPlan'
import { useStore } from '../lib/store'
import { fmtShort, plural, todayStr } from '../lib/util'
import { Icon, Link } from './ui'

const OFFLINE = import.meta.env.MODE === 'singlefile' // the chat preview cannot reach outside services

/**
 * Dashboard: what is special about today where you are. A public holiday there, and tonight's
 * concerts, games and shows nearby. "Where you are" is the city of the trip you are on today,
 * otherwise your home city, unless you ask it to use the browser's location.
 */
export function AroundToday() {
  const { moments, settings, ai, saveMoment, say } = useStore()
  const today = todayStr()
  const planned = useMemo(() => whereToday(moments, settings, today), [moments, settings, today])
  const [here, setHere] = useState<Spot | null>(null)
  const [locating, setLocating] = useState(false)
  const [locateError, setLocateError] = useState('')
  const spot = here ?? planned

  const [holidays, setHolidays] = useState<{ country: string; list: Holiday[] } | null>(null)
  const [events, setEvents] = useState<LocalEvent[] | null>(null)
  const [eventsError, setEventsError] = useState('')
  const [kind, setKind] = useState<EventKind | 'all'>('all')
  const [all, setAll] = useState(false)
  const at = spot ? `${spot.lat.toFixed(2)},${spot.lng.toFixed(2)}` : ''

  useEffect(() => {
    setHolidays(null)
    if (!spot || OFFLINE) return
    let live = true
    holidaysNear(spot, today).then((h) => live && setHolidays(h)).catch(() => live && setHolidays({ country: '', list: [] }))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, today])

  useEffect(() => {
    setEvents(null)
    setEventsError('')
    setKind('all')
    setAll(false)
    if (!spot || !ai.eventsKey || OFFLINE) return
    let live = true
    eventsNear(spot, ai.eventsKey, today)
      .then((list) => live && setEvents(list))
      .catch((e) => live && setEventsError(e instanceof EventsError ? e.message : 'Today’s events could not be loaded.'))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, today, ai.eventsKey])

  // Fireworks, markets, special dinners and the like: searched for once a day per place.
  const [special, setSpecial] = useState<SpecialDay | null>(null)
  const [searching, setSearching] = useState(false)
  const [specialError, setSpecialError] = useState('')
  const [added, setAdded] = useState<string[]>([])
  const look = async (where: Spot) => {
    setSearching(true)
    setSpecialError('')
    try {
      setSpecial(await findSpecials(where, ai.prefs, today))
    } catch (e) {
      setSpecialError(e instanceof AiError ? e.message : 'The search could not be run. Check the connection and try again.')
    } finally {
      setSearching(false)
    }
  }
  useEffect(() => {
    setSpecial(null)
    setSpecialError('')
    setAdded([])
    if (!spot || !ai.key || OFFLINE) return
    const kept = keptSpecials(spot, today)
    if (kept) setSpecial(kept)
    else look(spot)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, today, ai.key])

  /** On a trip, a find can go straight onto today's plan for the city you are in. */
  const addToTrip = async (item: Special) => {
    const trip = spot?.trip && moments.find((m) => m.id === spot.trip!.id)
    if (!trip || !spot) return
    const result = mergePlaces(trip, [{ city: spot.name, date: today, name: item.name, kind: SPECIAL_KINDS[item.kind].spot, note: [item.when, item.where, item.why].filter(Boolean).join(', ') }])
    try {
      if (result.added.length) await saveMoment(result.moment)
      setAdded((list) => [...list, item.name])
      say(result.added.length ? `Added to today on “${trip.title}”` : 'That is already on the trip')
    } catch {
      say('Could not add it. Try again.')
    }
  }

  const locate = async () => {
    setLocating(true)
    setLocateError('')
    try {
      setHere(await whereAmI())
    } catch (e) {
      setLocateError(e instanceof Error ? e.message : 'The browser could not work out where you are.')
    } finally {
      setLocating(false)
    }
  }

  const todays = holidays?.list.filter((h) => h.date === today) ?? []
  const soon = holidays?.list.filter((h) => h.date > today).slice(0, 3) ?? []
  const kinds = EVENT_KINDS.filter((k) => events?.some((e) => e.kind === k.value))
  const shown = (events ?? []).filter((e) => kind === 'all' || e.kind === kind)
  const search = spot ? `https://www.google.com/search?q=${encodeURIComponent(`events in ${spot.name}${spot.country ? `, ${spot.country}` : ''} today`)}` : ''

  return (
    <section className="w w-around t-white" aria-labelledby="around-title">
      <header className="around-head">
        <div>
          <h2 id="around-title" className="w-title">Around you today</h2>
          {spot ? (
            <p className="around-where">
              <Icon name="pin" size={16} />
              <strong>{spot.name}</strong>
              <span>
                {fmtShort(today)}
                {spot.from === 'trip' && spot.trip ? (
                  <>
                    , on <Link to={`moments/${spot.trip.id}`}>{spot.trip.title}</Link>
                  </>
                ) : spot.from === 'home' ? ', your home city' : ', where you are now'}
              </span>
            </p>
          ) : (
            <p className="w-note">
              Set your home city in <Link to="settings">Settings</Link>, or use where you are now, and this shows public holidays and what’s on nearby.
            </p>
          )}
        </div>
        <div className="around-actions">
          {here ? (
            <button type="button" className="chip-btn chip-btn-line" onClick={() => setHere(null)}>
              {planned ? `Back to ${planned.name}` : 'Stop using my location'}
            </button>
          ) : (
            <button type="button" className="chip-btn chip-btn-line" onClick={locate} disabled={locating}>
              <Icon name="pin" size={14} /> {locating ? 'Finding you' : 'Use where I am now'}
            </button>
          )}
        </div>
      </header>
      {locateError && <p className="form-error" role="alert">{locateError}</p>}

      {spot && OFFLINE && <p className="w-note">This preview can’t reach the holiday and events services. They work on the live site.</p>}

      {todays.map((h) => (
        <p key={h.name} className="around-holiday">
          <Icon name="star" size={18} />
          <span>
            <strong>Today is {h.name}</strong>, a public holiday in {holidays?.country}
            {h.regional ? ' (in some regions)' : ''}. Expect some shops, sights and transport to run on holiday hours.
          </span>
        </p>
      ))}
      {soon.length > 0 && (
        <p className="around-soon">
          <Icon name="calendar" size={15} /> Public {soon.length === 1 ? 'holiday' : 'holidays'} this week: {soon.map((h) => `${h.name} (${fmtShort(h.date)})`).join(', ')}
        </p>
      )}

      {spot && !OFFLINE && (
        <div className="around-special">
          <div className="around-sub">
            <h3>Special today</h3>
            {ai.key && special && !searching && (
              <button type="button" className="chip-btn chip-btn-line" onClick={() => look(spot)}>
                <Icon name="replay" size={14} /> Look again
              </button>
            )}
          </div>
          {!ai.key ? (
            <p className="around-empty">
              Fireworks, bonfires, markets, festivals and special dinners are found by searching the web with Gemini. Paste a Gemini key in <Link to="settings">Settings</Link> (the same one the planner uses) and they show here.
            </p>
          ) : searching ? (
            <p className="w-note">Searching for what’s special in {spot.name} today. This takes a few seconds.</p>
          ) : specialError ? (
            <p className="form-error" role="alert">
              {specialError}{' '}
              <button type="button" className="aichat-reset" onClick={() => look(spot)}>
                Try again
              </button>
            </p>
          ) : special && special.items.length === 0 ? (
            <p className="around-empty">The search found nothing out of the ordinary for today in {spot.name}.</p>
          ) : special ? (
            <>
              <ul className="special-list">
                {special.items.map((item) => {
                  const k = SPECIAL_KINDS[item.kind]
                  const link = item.source?.url || `https://www.google.com/search?q=${encodeURIComponent(`${item.name} ${spot.name} ${today}`)}`
                  return (
                    <li key={item.name} className={`special c-${k.color}`}>
                      <p className="special-top">
                        <span className="special-kind">{k.label}</span>
                        <span className="special-when">{item.when}</span>
                      </p>
                      <h4>{item.name}</h4>
                      {item.where && <p className="special-where">{item.where}</p>}
                      {item.why && <p className="special-why">{item.why}</p>}
                      <p className="special-foot">
                        <a href={link} target="_blank" rel="noreferrer">
                          {item.source ? 'Where this was found' : 'Search for it'}
                        </a>
                        {spot.from === 'trip' && (
                          <button type="button" className="chip-btn" onClick={() => addToTrip(item)} disabled={added.includes(item.name)}>
                            {added.includes(item.name) ? 'On today’s plan' : 'Add to today’s plan'}
                          </button>
                        )}
                      </p>
                    </li>
                  )
                })}
              </ul>
              <p className="around-foot">
                <span>
                  Found by Gemini searching Google, so check the source before you set out.
                  {special.sources.length > 0 && ' Pages it used: '}
                  {special.sources.map((src, i) => (
                    <span key={src.url}>
                      {i > 0 && ', '}
                      <a href={src.url} target="_blank" rel="noreferrer">
                        {src.title}
                      </a>
                    </span>
                  ))}
                  {special.sources.length > 0 && '.'}
                </span>
              </p>
              {special.suggestions && <iframe className="special-google" title="Google Search suggestions for this answer" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={special.suggestions} />}
            </>
          ) : null}
        </div>
      )}

      {spot && !OFFLINE && (
        <div className="around-events">
          <div className="around-sub">
            <h3>Tickets on sale for today</h3>
          </div>
          {!ai.eventsKey ? (
            <p className="around-empty">
              Concerts, games and shows near you can be listed here. It needs a free Ticketmaster key, pasted once in <Link to="settings">Settings</Link>. Until then:{' '}
              <a href={search} target="_blank" rel="noreferrer">
                search what’s on in {spot.name}
              </a>
              .
            </p>
          ) : eventsError ? (
            <p className="form-error" role="alert">{eventsError}</p>
          ) : !events ? (
            <p className="w-note">Looking for what’s on today</p>
          ) : events.length === 0 ? (
            <p className="around-empty">
              Nothing is listed for today within 30 km. Ticketmaster mostly covers North America, the UK and Ireland, parts of Europe, Australia and New Zealand, and only ticketed events.{' '}
              <a href={search} target="_blank" rel="noreferrer">
                Search what’s on in {spot.name}
              </a>
              .
            </p>
          ) : (
            <>
              <div className="around-kinds" role="group" aria-label="Kind of event">
                <button type="button" aria-pressed={kind === 'all'} onClick={() => setKind('all')}>
                  All {events.length}
                </button>
                {kinds.map((k) => (
                  <button key={k.value} type="button" className={`c-${k.color}`} aria-pressed={kind === k.value} onClick={() => setKind(k.value)}>
                    <i aria-hidden="true" /> {k.label} {events.filter((e) => e.kind === k.value).length}
                  </button>
                ))}
              </div>
              <ul className="around-list">
                {shown.slice(0, all ? 60 : 6).map((e) => {
                  const k = EVENT_KINDS.find((x) => x.value === e.kind)!
                  return (
                    <li key={e.id}>
                      <a href={e.url} target="_blank" rel="noreferrer" className={`around-row c-${k.color}`}>
                        <span className="around-time">{e.time || 'Today'}</span>
                        <span className="around-text">
                          <strong>{e.name}</strong>
                          <span>
                            {[e.venue, e.km != null ? `${e.km < 10 ? e.km.toFixed(1) : Math.round(e.km)} km away` : ''].filter(Boolean).join(', ')}
                          </span>
                        </span>
                        <span className="around-kind">{e.genre || k.label}</span>
                      </a>
                    </li>
                  )
                })}
              </ul>
              <p className="around-foot">
                {shown.length > 6 && (
                  <button type="button" className="chip-btn chip-btn-line" onClick={() => setAll((v) => !v)}>
                    {all ? 'Show fewer' : `Show all ${shown.length}`}
                  </button>
                )}
                <span>
                  {plural(events.length, 'ticketed event')} within 30 km, from Ticketmaster. Markets and free festivals are not listed:{' '}
                  <a href={search} target="_blank" rel="noreferrer">
                    search for more
                  </a>
                  .
                </span>
              </p>
            </>
          )}
        </div>
      )}
    </section>
  )
}
