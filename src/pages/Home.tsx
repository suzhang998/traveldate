import { useMemo, useState } from 'react'
import { coverOf, useStore } from '../lib/store'
import { go } from '../lib/router'
import { totals } from '../lib/stats'
import { allSpots, cityOfStay, modeOf } from '../lib/cities'
import { byRegion } from '../lib/regions'
import { aroundTheEarth, daysBetween, fmtRange, fmtShort, plural, timeOf, toDateStr, todayStr, yearOf } from '../lib/util'
import { WorldMap } from '../components/WorldMap'
import { MomentForm } from '../components/MomentForm'
import { DatesWidget } from '../components/dates'
import { PdfTripButton } from '../components/PdfTrip'
import { TodayWidget } from '../components/today'
import { daysUntil } from '../components/trip'
import { Icon, Link, Photo } from '../components/ui'

const WORLD_COUNTRIES = 195

export function Home() {
  const { settings, moments, media, chapters } = useStore()
  const [adding, setAdding] = useState(false)

  const t = useMemo(() => totals(moments, media), [moments, media])
  const grouped = useMemo(() => byRegion(t.countries.map((c) => c.name)), [t.countries])
  const next = t.upcoming[0]
  const latest = useMemo(() => [...t.past].reverse(), [t.past])
  const prints = useMemo(() => latest.map((m) => ({ m, cover: coverOf(m, media) })).filter((x) => x.cover).slice(0, 3), [latest, media])
  const days = settings.together_since ? daysBetween(settings.together_since, toDateStr(new Date())) : null
  const reviewYear = latest[0] ? yearOf(latest[0].start_date) : new Date().getFullYear()
  const wishes = t.upcoming.reduce((n, m) => n + allSpots(m).filter((s) => !s.done).length, 0)
  const laps = t.flownKm / 40075
  const lapPct = laps >= 1 ? (laps % 1 || 1) * 100 : laps * 100

  // The next place you have not reached yet. On a trip with several cities that is the next city
  // on the route, which comes sooner than the next trip.
  const today = todayStr()
  const leg = useMemo(() => {
    const ahead = moments
      .filter((m) => m.start_date <= today && today <= (m.end_date ?? m.start_date))
      .flatMap((m) => m.cities.filter((c) => c.arrive > today).map((city) => ({ trip: m, city })))
      .sort((a, b) => a.city.arrive.localeCompare(b.city.arrive))[0]
    return ahead && (!next || ahead.city.arrive <= next.start_date) ? ahead : null
  }, [moments, today, next])
  const legStay = leg ? leg.trip.stays.find((st) => cityOfStay(leg.trip, st).id === leg.city.id) : undefined
  const legRide = leg?.city.transports[0]
  const legDays = leg ? daysUntil(leg.city.arrive) : 0
  // Cities still to come, for the row under the countdown: the rest of this trip, or all of the next one.
  const citiesAhead = leg ? leg.trip.cities.filter((c) => c.arrive > leg.city.arrive) : next && next.cities.length > 1 ? next.cities.slice(1) : []

  const nextFlight = next?.flights[0]
  const nextStay = next?.stays[0]
  const nextDays = next ? daysUntil(next.start_date) : 0

  return (
    <div className="page dash">
      <header className="dash-hello">
        <h1 className="names">
          {settings.name_a} <span className="amp">&amp;</span> {settings.name_b}
        </h1>
        <div className="dash-hello-side">
          {days != null && days >= 0 && (
            <span className="sticker sticker-jade">
              <Icon name="heart" size={16} /> Day {(days + 1).toLocaleString()} together
            </span>
          )}
          <PdfTripButton />
          <button type="button" className="btn" onClick={() => setAdding(true)}>
            <Icon name="plus" size={16} /> Add a trip
          </button>
        </div>
      </header>

      <div className="grid">
        {/* While a trip is under way, the day's brief leads the page. */}
        <TodayWidget show="active" />

        {/* Next trip */}
        <section className="w w-next t-sun" aria-label={leg ? 'Next city' : 'Next trip'}>
          {leg ? (
            <>
              <p className="w-label">Next city on {leg.trip.title}</p>
              <div className="next-count">
                <span className="next-num">{legDays}</span>
                <span className="next-unit">
                  {legDays === 1 ? 'day' : 'days'} until
                  <strong>{leg.city.name}</strong>
                </span>
              </div>
              <p className="next-title">
                {leg.city.country}, {fmtRange(leg.city.arrive, leg.city.leave === leg.city.arrive ? null : leg.city.leave)}
              </p>
              <ul className="chips">
                {legRide ? (
                  <li className="chip chip-ink">
                    <Icon name={modeOf(legRide.mode).icon} size={15} /> {modeOf(legRide.mode).label}
                    {legRide.from_name ? ` from ${legRide.from_name}` : ''}
                    {legRide.depart ? `, ${fmtShort(legRide.depart)} ${timeOf(legRide.depart)}` : ''}
                  </li>
                ) : (
                  <li className="chip chip-open">
                    <Icon name="train" size={15} /> No ride there added yet
                  </li>
                )}
                {legStay ? (
                  <li className="chip">
                    <Icon name="bed" size={15} /> {legStay.name}
                  </li>
                ) : (
                  <li className="chip chip-open">
                    <Icon name="bed" size={15} /> No stay added yet
                  </li>
                )}
                {leg.city.spots.length > 0 && (
                  <li className="chip">
                    <Icon name="star" size={15} /> {plural(leg.city.spots.length, 'place')} on the list
                  </li>
                )}
              </ul>
              {(citiesAhead.length > 0 || next) && (
                <ul className="next-ahead" aria-label="After that">
                  {citiesAhead.map((c) => (
                    <li key={c.id}>
                      <Link to={`moments/${leg.trip.id}/${c.id}`}>
                        <strong>{c.name}</strong> in {plural(daysUntil(c.arrive), 'day')}
                      </Link>
                    </li>
                  ))}
                  {next && (
                    <li>
                      <Link to={`moments/${next.id}`}>
                        Next trip: <strong>{next.place}</strong> in {plural(nextDays, 'day')}
                      </Link>
                    </li>
                  )}
                </ul>
              )}
              <Link to={`moments/${leg.trip.id}/${leg.city.id}`} className="btn btn-ink">
                Open {leg.city.name}
              </Link>
              <span className="stamp-badge" aria-hidden="true">
                <Icon name={legRide ? modeOf(legRide.mode).icon : 'pin'} size={34} />
              </span>
            </>
          ) : next ? (
            <>
              <p className="w-label">Next trip</p>
              <div className="next-count">
                <span className="next-num">{nextDays}</span>
                <span className="next-unit">
                  {nextDays === 1 ? 'day' : 'days'} until
                  <strong>{next.place}</strong>
                </span>
              </div>
              <p className="next-title">{next.title}</p>
              <ul className="chips">
                <li className="chip chip-ink">
                  <Icon name="calendar" size={15} /> {fmtRange(next.start_date, next.end_date)}
                </li>
                {nextFlight ? (
                  <li className="chip">
                    <Icon name="plane" size={15} /> {nextFlight.from} to {nextFlight.to}, {fmtShort(nextFlight.depart)} {timeOf(nextFlight.depart)}
                  </li>
                ) : (
                  <li className="chip chip-open">
                    <Icon name="plane" size={15} /> No flight added yet
                  </li>
                )}
                {nextStay ? (
                  <li className="chip">
                    <Icon name="bed" size={15} /> {nextStay.name}
                  </li>
                ) : (
                  <li className="chip chip-open">
                    <Icon name="bed" size={15} /> No stay added yet
                  </li>
                )}
                {allSpots(next).length > 0 && (
                  <li className="chip">
                    <Icon name="star" size={15} /> {plural(allSpots(next).length, 'place')} on the list
                  </li>
                )}
              </ul>
              {citiesAhead.length > 0 && (
                <ul className="next-ahead" aria-label="Cities on this trip">
                  <li>
                    <Link to={`moments/${next.id}/${next.cities[0].id}`}>
                      <strong>{next.cities[0].name}</strong> first
                    </Link>
                  </li>
                  {citiesAhead.map((c) => (
                    <li key={c.id}>
                      <Link to={`moments/${next.id}/${c.id}`}>
                        <strong>{c.name}</strong> in {plural(daysUntil(c.arrive), 'day')}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <Link to={`moments/${next.id}`} className="btn btn-ink">
                Open this trip
              </Link>
              <span className="stamp-badge" aria-hidden="true">
                <Icon name="plane" size={34} />
              </span>
            </>
          ) : (
            <>
              <p className="w-label">Next trip</p>
              <p className="next-empty">Nothing on the calendar yet.</p>
              <p className="w-note">Add a trip with a future date and its countdown starts here.</p>
              <button type="button" className="btn btn-ink" onClick={() => setAdding(true)}>
                Plan the next one
              </button>
            </>
          )}
        </section>

        {/* Map */}
        <Link to="map" className="w w-map t-azure" label="Open the map">
          <div className="w-map-canvas">
            <WorldMap moments={moments} selectedId={null} onSelect={() => {}} compact />
          </div>
          <p className="w-map-caption">
            <span>Open the map</span>
            <span>{t.countries.length ? `${plural(t.countries.length, 'country', 'countries')} colored in` : 'Nothing colored in yet'}</span>
          </p>
        </Link>

        {/* Counters */}
        <section className="w w-count t-tangerine">
          <p className="count-num">{t.countries.length}</p>
          <p className="count-label">{t.countries.length === 1 ? 'Country' : 'Countries'}</p>
          <p className="count-note">{Math.round((t.countries.length / WORLD_COUNTRIES) * 100)}% of the world</p>
        </section>
        <section className="w w-count t-pink">
          <p className="count-num">{t.cities.length}</p>
          <p className="count-label">{t.cities.length === 1 ? 'City' : 'Cities'}</p>
          <p className="count-note">from your trips and stays</p>
        </section>
        <section className="w w-count t-jade">
          <p className="count-num">{t.trips}</p>
          <p className="count-label">{t.trips === 1 ? 'Trip' : 'Trips'}</p>
          <p className="count-note">plus {plural(t.celebrations, 'celebration')}</p>
        </section>
        <section className="w w-count t-azure">
          <p className="count-num">{t.flights}</p>
          <p className="count-label">{t.flights === 1 ? 'Flight' : 'Flights'}</p>
          <p className="count-note">{t.flownKm ? `${t.flownKm.toLocaleString()} km in the air` : 'none logged yet'}</p>
        </section>
        <section className="w w-count t-violet">
          <p className="count-num">{t.nights}</p>
          <p className="count-label">Hotel {t.nights === 1 ? 'night' : 'nights'}</p>
          <p className="count-note">{t.nights ? 'away from your own bed' : 'none logged yet'}</p>
        </section>
        <section className="w w-count t-sun">
          <p className="count-num">{t.spots}</p>
          <p className="count-label">{t.spots === 1 ? 'Place' : 'Places'} visited</p>
          <p className="count-note">{wishes ? `${wishes} more on the wish list` : 'ticked off the list'}</p>
        </section>

        {/* Before a trip, a preview of its days sits under the counters. */}
        <TodayWidget show="preview" />

        {/* Coming up */}
        <section className="w w-upcoming t-white">
          <h2 className="w-title">Coming up</h2>
          {t.upcoming.length === 0 && <p className="w-note">No upcoming trips. Add one to start a countdown.</p>}
          <ul className="upcoming-list">
            {t.upcoming.slice(0, 4).map((m) => (
              <li key={m.id}>
                <Link to={`moments/${m.id}`} className="upcoming-row">
                  <span className="upcoming-days">
                    <strong>{daysUntil(m.start_date)}</strong>
                    <span>days</span>
                  </span>
                  <span className="upcoming-text">
                    <span className="upcoming-title">{m.title}</span>
                    <span className="upcoming-meta">
                      {m.place}, {fmtRange(m.start_date, m.end_date)}
                    </span>
                    <span className="upcoming-ready">
                      <span className={m.flights.length ? 'is-set' : ''}>
                        <Icon name="plane" size={14} /> {m.flights.length ? plural(m.flights.length, 'flight') : 'No flights'}
                      </span>
                      <span className={m.stays.length ? 'is-set' : ''}>
                        <Icon name="bed" size={14} /> {m.stays.length ? plural(m.stays.length, 'stay') : 'No stays'}
                      </span>
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <DatesWidget />

        {/* Latest photos */}
        <section className="w w-photos t-pinksoft">
          <h2 className="w-title">Latest frames</h2>
          {prints.length === 0 ? (
            <p className="w-note">Photos from your latest trips land here.</p>
          ) : (
            <div className={`prints prints-${prints.length}`}>
              {prints.map(({ m, cover }, i) => (
                <Photo key={m.id} media={cover!} print className={`print-${i}`} onClick={() => go(`moments/${m.id}`)} label={`Open ${m.title}`} />
              ))}
            </div>
          )}
          <p className="w-note">
            {plural(t.photos, 'photo')}
            {t.videos ? ` and ${plural(t.videos, 'video')}` : ''} so far
          </p>
        </section>

        {/* Countries by region */}
        <section className="w w-regions t-white" aria-label="Countries visited by region">
          <div className="regions-head">
            <p className="regions-total">
              <strong>{t.countries.length}</strong>
              <span>{t.countries.length === 1 ? 'country visited' : 'countries visited'}</span>
            </p>
            <p className="w-note">
              {grouped.regions.filter((r) => r.countries.length).length} of {grouped.regions.length} parts of the world so far
            </p>
          </div>
          <ul className="regions">
            {grouped.regions.map((r) => (
              <li key={r.id} className={`region c-${r.color} ${r.countries.length ? '' : 'is-empty'}`}>
                <span className="region-num">{r.countries.length}</span>
                <span className="region-name">{r.label}</span>
                <span className="region-list">{r.countries.length ? r.countries.join(', ') : 'Not yet'}</span>
              </li>
            ))}
          </ul>
          {grouped.elsewhere.length > 0 && <p className="w-note">Elsewhere: {grouped.elsewhere.join(', ')}</p>}
        </section>

        {/* In the air */}
        <section className="w w-air t-ink">
          <p className="w-label">Flown to be together</p>
          <p className="air-num">
            {t.flownKm.toLocaleString()} <span>km</span>
          </p>
          <p className="w-note">
            {t.flownKm === 0 ? 'Add flights to your trips and the distance adds up here.' : aroundTheEarth(t.flownKm)}
          </p>
          <div className="air-track" aria-hidden="true">
            <span style={{ width: `${Math.max(4, Math.min(100, lapPct))}%` }} />
            <Icon name="plane" size={20} />
          </div>
        </section>

        <Link to="met" className="w w-door t-violet">
          <span className="door-icon">
            <Icon name="chat" size={26} />
          </span>
          <span className="door-name">How we met</span>
          <span className="w-note">{chapters.length ? `The first messages, in ${plural(chapters.length, 'chapter')}` : 'The first messages, kept as they were'}</span>
        </Link>
        <Link to="review" className="w w-door t-pink">
          <span className="door-icon">
            <Icon name="play" size={26} />
          </span>
          <span className="door-name">{reviewYear} in review</span>
          <span className="w-note">Story cards and a short film</span>
        </Link>
      </div>

      {adding && <MomentForm onClose={() => setAdding(false)} onSaved={(m) => go(`moments/${m.id}`)} />}
    </div>
  )
}
