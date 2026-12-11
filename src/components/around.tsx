import { useEffect, useMemo, useState } from 'react'
import { EVENT_KINDS, EventsError, SPECIAL_KINDS, eventsNear, findSpecials, holidaysNear, keptSpecials, placeSpecials, sampleSpecials, whereAmI, whereToday, type EventKind, type Holiday, type LocalEvent, type Special, type SpecialDay, type Spot } from '../lib/around'
import { AiError } from '../lib/ai'
import { mergePlaces } from '../lib/aiPlan'
import { briefFor, wearTips } from '../lib/advice'
import { SPOT_KINDS } from '../lib/colors'
import { findGooglePhoto } from '../lib/googlePlaces'
import { findPlacePic, type PlacePic } from '../lib/placePics'
import { themeImage, themeOf, type Theme } from '../lib/themes'
import { useStore } from '../lib/store'
import { addDays, fmtShort, plural, todayStr } from '../lib/util'
import { describe, getWeather, sampleWeather, type Weather } from '../lib/weather'
import { DayMap, type DayPin } from './daymap'
import { SkyIcon } from './planner'
import { Icon, Link } from './ui'

const OFFLINE = import.meta.env.MODE === 'singlefile' // the chat preview cannot reach outside services

/** The drawn scene used when no photo is found: by the words of the find first, then by its kind. */
const KIND_SCENE: Record<Special['kind'], Theme> = { fireworks: 'newyear', bonfire: 'autumn', festival: 'party', market: 'city', lights: 'city', parade: 'party', food: 'food', music: 'music', sports: 'city', culture: 'city', family: 'party', other: 'journey' }

/**
 * The picture on a find's card. A photo of the place it happens at, looked up by the venue and
 * then by the find's own name: free sources first (Wikipedia, Wikimedia Commons, Pexels), then
 * Google Places if a Maps key is set. It is a photo of the place, not of today's event, and its
 * source is shown on it. When nothing is found, a drawn scene that suits the kind of event.
 */
function SpecialPic({ item, city }: { item: Special; city: string }) {
  const [web, setWeb] = useState<PlacePic | null>(null)
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    setWeb(null)
    setBroken(false)
    if (OFFLINE) return
    let live = true
    ;(async () => {
      const tries = [item.where, item.name].filter((t) => t && t.length > 3)
      for (const q of tries) {
        const pic = await findPlacePic(q, city).catch(() => null)
        if (!live) return
        if (pic) return setWeb(pic)
      }
      for (const q of tries) {
        const pic = await findGooglePhoto(q, city).catch(() => null)
        if (!live) return
        if (pic) return setWeb(pic)
      }
    })()
    return () => {
      live = false
    }
  }, [item.name, item.where, city])

  if (web && !broken) {
    return (
      <a className="special-pic is-photo" href={web.page} target="_blank" rel="noreferrer" title={`A photo of the place, from ${web.source}: ${web.title}${web.credit ? `, by ${web.credit}` : ''}. Not a photo of today’s event. Open its page for the author and licence.`}>
        <img src={web.url} alt={`${item.where || item.name}, from ${web.source}`} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" onError={() => setBroken(true)} />
        <span className="place-pic-src">{web.source === 'Wikimedia Commons' ? 'Commons' : web.source === 'Google Maps' ? `Google${web.credit ? ` · ${web.credit}` : ''}` : web.source}</span>
      </a>
    )
  }
  const words = themeOf(`${item.name} ${item.why}`, '', 'trip')
  return (
    <span className="special-pic" aria-hidden="true">
      <img src={themeImage(words === 'journey' ? KIND_SCENE[item.kind] : words, item.name)} alt="" />
    </span>
  )
}

const deg = (n: number | null) => (n == null ? '–' : `${Math.round(n)}°`)

/**
 * The "Special today" page, reached from the top bar. The weather where you are, whether it is a public holiday
 * there, what is happening around you (fireworks, markets, special dinners and the like), and
 * tonight's ticketed events. "Where you are" is the city of the trip you are on today, otherwise
 * your home city, unless you ask it to use the browser's location.
 */
export function AroundToday() {
  const { moments, settings, ai, saveMoment, say } = useStore()
  const today = todayStr()
  const planned = useMemo(() => whereToday(moments, settings, today), [moments, settings, today])
  const [here, setHere] = useState<Spot | null>(null)
  const [locating, setLocating] = useState(false)
  const [locateError, setLocateError] = useState('')
  const spot = here ?? planned

  const [weather, setWeather] = useState<Weather | null>(null)
  const [more, setMore] = useState(false)
  const [holidays, setHolidays] = useState<{ country: string; list: Holiday[] } | null>(null)
  const [events, setEvents] = useState<LocalEvent[] | null>(null)
  const [eventsError, setEventsError] = useState('')
  const [kind, setKind] = useState<EventKind | 'all'>('all')
  const [all, setAll] = useState(false)
  const at = spot ? `${spot.lat.toFixed(2)},${spot.lng.toFixed(2)}` : ''

  useEffect(() => {
    setWeather(null)
    if (!spot) return
    let live = true
    const sample = () => live && setWeather(sampleWeather(spot.lat, spot.lng, today, addDays(today, 2)))
    if (OFFLINE) sample()
    else getWeather(spot.lat, spot.lng, today, addDays(today, 2)).then((w) => live && setWeather(w)).catch(sample)
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, today])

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
      setSpecial(await findSpecials(where, ai.prefs, ai.searchKey, today))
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
    setMore(false)
    if (!spot) return
    if (OFFLINE) return setSpecial(sampleSpecials(spot)) // the chat preview cannot search: show made-up finds so the page can be seen
    if (!ai.key) return
    const kept = keptSpecials(spot, today)
    if (kept) setSpecial(kept)
    else look(spot)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, today, ai.key])

  // Each find is looked up on the map, one at a time, so it can be shown as a pin.
  const pending = !OFFLINE && !!special && special.items.some((i) => !i.placed)
  useEffect(() => {
    if (!pending || !special || !spot) return
    let live = true
    placeSpecials(special, spot, today, (next) => live && setSpecial(next), () => live)
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, special?.at, at])

  // What is planned for today, when today is a day of a trip.
  const [hot, setHot] = useState<string | null>(null)
  const trip = spot?.trip ? moments.find((m) => m.id === spot.trip!.id) : undefined
  const brief = useMemo(() => (trip ? briefFor(trip, today, settings) : null), [trip, today, settings])
  const next = useMemo(() => moments.filter((m) => m.kind === 'trip' && m.start_date > today).sort((a, b) => a.start_date.localeCompare(b.start_date))[0], [moments, today])
  const stops = useMemo<DayPin[]>(
    () => (brief?.planned ?? []).map((p, i) => ({ p, n: i + 1 })).filter((x) => x.p.lat != null && x.p.lng != null).map(({ p, n }) => ({ id: p.id, label: String(n), name: p.name, note: p.note, color: (SPOT_KINDS.find((k) => k.value === p.kind) ?? SPOT_KINDS[0]).color, lat: p.lat!, lng: p.lng! })),
    [brief],
  )
  const finds = useMemo<DayPin[]>(
    () => (special?.items ?? []).map((item, i) => ({ item, i })).filter((x) => x.item.lat != null && x.item.lng != null).map(({ item, i }) => ({ id: `find-${i}`, label: String.fromCharCode(65 + i), name: item.name, note: [item.when, item.where].filter(Boolean).join(', '), color: SPECIAL_KINDS[item.kind].color, lat: item.lat!, lng: item.lng! })),
    [special],
  )
  const centre = useMemo<[number, number]>(() => [spot?.lng ?? 0, spot?.lat ?? 0], [spot?.lng, spot?.lat])

  /** On a trip, a find can go straight onto today's plan for the city you are in. */
  const addToTrip = async (item: Special) => {
    if (!trip || !spot) return
    const result = mergePlaces(trip, [{ city: spot.name, date: today, name: item.name, kind: SPECIAL_KINDS[item.kind].spot, note: [item.when, item.where, item.why].filter(Boolean).join(', ') }])
    if (item.lat != null && item.lng != null) {
      const put = result.added[0]
      result.moment.cities.forEach((c) => c.spots.forEach((sp) => {
        if (put && sp.id === put.spotId) Object.assign(sp, { lat: item.lat, lng: item.lng })
      }))
    }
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

  const now = weather?.days.find((d) => d.date === today) ?? null
  const sky = now ? describe(now.code) : null
  const tip = now && weather ? wearTips(now, weather.kind)[0]?.text : ''
  const cards = special?.items ?? []

  return (
    <section className="w w-special t-white" aria-labelledby="around-title">
      <header className="around-head">
        <div>
          <h2 id="around-title" className="special-title">Special today</h2>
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
              Set your home city in <Link to="settings">Settings</Link>, or use where you are now, and this shows the weather, public holidays and what’s happening nearby.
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

      {spot && (
        <div className="sp-grid">
          <aside className="sp-side">
            <div className="sp-weather">
              {now && sky ? (
                <>
                  <div className="sp-now">
                    <SkyIcon sky={sky.sky} />
                    <p className="sp-temp">{deg(now.hi)}</p>
                    <p className="sp-sky">
                      <strong>{sky.label}</strong>
                      <span>
                        Low {deg(now.lo)}
                        {now.feels != null && now.lo != null && now.feels < now.lo - 2 ? `, feels ${deg(now.feels)}` : ''}
                      </span>
                    </p>
                  </div>
                  <p className="sp-facts">
                    {now.rain != null && <span>{weather?.kind === 'actual' ? `${now.rain} mm rain` : `${Math.round(now.rain)}% chance of rain or snow`}</span>}
                    {now.wind != null && <span>Wind to {Math.round(now.wind)} km/h</span>}
                    {weather?.kind === 'sample' && <span>Sample weather</span>}
                    {weather?.kind === 'typical' && <span>Typical for the date</span>}
                  </p>
                  {tip && <p className="sp-tip">{tip}</p>}
                  <ul className="sp-next">
                    {weather!.days.filter((d) => d.date > today).slice(0, 2).map((d) => (
                      <li key={d.date}>
                        <span>{fmtShort(d.date)}</span>
                        <SkyIcon sky={describe(d.code).sky} />
                        <strong>
                          {deg(d.hi)} <em>{deg(d.lo)}</em>
                        </strong>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="sp-sky">Getting the weather</p>
              )}
            </div>

            {todays.map((h) => (
              <p key={h.name} className="around-holiday">
                <Icon name="star" size={18} />
                <span>
                  <strong>Today is {h.name}</strong>, a public holiday in {holidays?.country}
                  {h.regional ? ' (in some regions)' : ''}. Expect holiday hours.
                </span>
              </p>
            ))}
            {soon.length > 0 && (
              <p className="around-soon">
                <Icon name="calendar" size={15} /> Public {soon.length === 1 ? 'holiday' : 'holidays'} this week: {soon.map((h) => `${h.name} (${fmtShort(h.date)})`).join(', ')}
              </p>
            )}

            <section className="sp-plan" aria-labelledby="plan-title">
              <h3 id="plan-title">Planned for today</h3>
              {brief ? (
                <>
                  <ol className="sp-steps">
                    {brief.journeys.map((j, n) => (
                      <li key={`j${n}`} className="is-move">
                        <span className="sp-ico">
                          <Icon name={j.icon} size={16} />
                        </span>
                        <span>
                          <strong>{j.depart ? `${j.depart}, ` : ''}{j.label}</strong>
                        </span>
                      </li>
                    ))}
                    {brief.checkOut.map((st) => (
                      <li key={`o${st.id}`} className="is-move">
                        <span className="sp-ico">
                          <Icon name="bed" size={16} />
                        </span>
                        <span>
                          <strong>Check out of {st.name}</strong>
                        </span>
                      </li>
                    ))}
                    {brief.planned.map((p, n) => {
                      const k = SPOT_KINDS.find((x) => x.value === p.kind) ?? SPOT_KINDS[0]
                      return (
                        <li key={p.id} className={`is-stop c-${k.color} ${hot === p.id ? 'is-hot' : ''}`} onPointerEnter={() => setHot(p.id)} onPointerLeave={() => setHot(null)}>
                          <span className="sp-no">{n + 1}</span>
                          <span>
                            <strong>{p.name}</strong>
                            {p.note && <em>{p.note}</em>}
                            {(p.lat == null || p.lng == null) && <em>Not on the map yet. Open the trip and it is looked up.</em>}
                          </span>
                        </li>
                      )
                    })}
                    {brief.checkIn.map((st) => (
                      <li key={`i${st.id}`} className="is-move">
                        <span className="sp-ico">
                          <Icon name="bed" size={16} />
                        </span>
                        <span>
                          <strong>Check in at {st.name}</strong>
                        </span>
                      </li>
                    ))}
                  </ol>
                  {brief.planned.length === 0 && (
                    <p className="w-note">
                      Nothing is filed under today yet.{brief.todo.length > 0 && ` Still on your list in ${brief.sleep.name}: ${brief.todo.map((t) => t.name).join(', ')}.`}
                    </p>
                  )}
                  {brief.staying && <p className="sp-stay">Tonight: {brief.staying.name}</p>}
                  {trip && (
                    <Link to={`moments/${trip.id}`} className="sp-open">
                      Open the trip to change the plan
                    </Link>
                  )}
                </>
              ) : (
                <p className="w-note">
                  You’re not on a trip today, so nothing is planned.{next ? ` “${next.title}” starts ${fmtShort(next.start_date)}.` : ''}
                </p>
              )}
            </section>
          </aside>

          <div className="sp-main">
            <DayMap centre={centre} stops={stops} finds={finds} hot={hot} onHot={setHot} place={spot.name} />
            {pending && <p className="around-foot">Finding today’s special things on the map, one at a time.</p>}
          </div>
        </div>
      )}

      {spot && (
        <div className="sp-finds">
          <div className="sp-main">
            <div className="around-sub">
              <h3>{special?.checked === false ? 'Usually special around now' : 'Happening around you'}</h3>
              {ai.key && special && !searching && !OFFLINE && (
                <button type="button" className="chip-btn chip-btn-line" onClick={() => look(spot)}>
                  <Icon name="replay" size={14} /> Look again
                </button>
              )}
            </div>
            {OFFLINE && (
              <p className="around-unchecked" role="note">
                <strong>Sample finds.</strong> This preview can’t search the web, so these four are made up to show the page. On the live site they come from a real search for your town and date.
              </p>
            )}
            {!OFFLINE && !ai.key ? (
              <p className="around-empty">
                Fireworks, bonfires, markets, festivals and special dinners are found by searching the web and reading the results with Gemini. Paste a Gemini key in <Link to="settings">Settings</Link> (the same one the planner uses) and they show here.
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
            ) : special && cards.length === 0 ? (
              <p className="around-empty">{special.checked === false ? `No live search is available, and nothing well known usually happens in ${spot.name} around this date.` : `The search found nothing out of the ordinary for today in ${spot.name}.`}</p>
            ) : special ? (
              <>
                {special.checked === false && (
                  <p className="around-unchecked" role="note">
                    <strong>Not checked for today.</strong> {special.why ? `${special.why.split('. ')[0].replace(/\.+$/, '')}.` : 'No live search is available.'} These are things that usually happen in {spot.name} around this time of year, from what Gemini knows. Confirm each one before you go. For live results, add a free web search key in <Link to="settings">Settings</Link>.
                  </p>
                )}
                <ul className="special-list">
                  {cards.slice(0, more ? 10 : 6).map((item, n) => {
                    const k = SPECIAL_KINDS[item.kind]
                    const link = item.source?.url || `https://www.google.com/search?q=${encodeURIComponent(`${item.name} ${spot.name} ${today}`)}`
                    return (
                      <li key={item.name} className={`special c-${k.color} ${hot === `find-${n}` ? 'is-hot' : ''}`} onPointerEnter={() => setHot(`find-${n}`)} onPointerLeave={() => setHot(null)}>
                        <SpecialPic item={item} city={spot.name} />
                        <p className="special-top">
                          <span className="special-kind">
                            {item.lat != null && <b>{String.fromCharCode(65 + n)}</b>}
                            {k.label}
                          </span>
                          <span className="special-when">{item.when}</span>
                        </p>
                        <h4>{item.name}</h4>
                        {item.where && <p className="special-where">{item.where}</p>}
                        {item.why && <p className="special-why">{item.why}</p>}
                        <p className="special-foot">
                          <a href={link} target="_blank" rel="noreferrer">
                            {special.checked === false ? 'Check it’s on today' : item.source ? 'Where this was found' : 'Search for it'}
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
                  {cards.length > 6 && (
                    <button type="button" className="chip-btn chip-btn-line" onClick={() => setMore((v) => !v)}>
                      {more ? 'Show fewer' : `Show all ${cards.length}`}
                    </button>
                  )}
                  <span>
                    {OFFLINE ? 'Sample finds for the preview.' : special.checked === false ? 'From Gemini’s memory, not from a search.' : special.via === 'web' ? 'Found by a web search (Tavily) and read by Gemini, so check the source before you set out.' : 'Found by Gemini searching Google, so check the source before you set out.'}
                    {special.sources.length > 0 && ' Pages used: '}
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

            {!OFFLINE && ai.eventsKey && (
              <details className="sp-tickets" open>
                <summary>
                  <Icon name="ticket" size={16} /> Tickets on sale for today
                  {events && <span>{events.length}</span>}
                </summary>
                {eventsError ? (
                  <p className="form-error" role="alert">{eventsError}</p>
                ) : !events ? (
                  <p className="w-note">Looking for what’s on today</p>
                ) : events.length === 0 ? (
                  <p className="around-empty">
                    Nothing is listed for today within 30 km.{' '}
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
                                <span>{[e.venue, e.km != null ? `${e.km < 10 ? e.km.toFixed(1) : Math.round(e.km)} km away` : ''].filter(Boolean).join(', ')}</span>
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
                      <span>{plural(events.length, 'ticketed event')} within 30 km, from Ticketmaster.</span>
                    </p>
                  </>
                )}
              </details>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
