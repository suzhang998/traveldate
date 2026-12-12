import { openCalendar } from '../components/calendar'
import { BookingCheck, FlightsToBook, useToBookCount } from '../components/bookcheck'
import { useMemo, useState } from 'react'
import type { Flight, Kind, Media, Moment } from '../lib/types'
import { coverOf, useStore } from '../lib/store'
import { go } from '../lib/router'
import { isUpcoming } from '../lib/stats'
import { momentColor, type ColorName } from '../lib/colors'
import { themeFor, THEME_NAMES } from '../lib/themes'
import { byCountry, cityNights, duration, mediaForCity, modeOf, staysForCity, type CityGroup, type CountryGroup } from '../lib/cities'
import { daysBetween, fmtDate, fmtRange, hashStr, plural, todayStr } from '../lib/util'
import { Lightbox } from '../components/Lightbox'
import { MomentForm } from '../components/MomentForm'
import { PdfTripButton } from '../components/PdfTrip'
import { MiniMap, type MapContext } from '../components/MiniMap'
import { CityPlanner, WeatherStrip } from '../components/planner'
import { Uploader } from '../components/Uploader'
import { BoardingPass, FlightForm, JourneyCard, countdownLabel, daysUntil, nightsOf } from '../components/trip'
import { Icon, Link, Segmented } from '../components/ui'

type Filter = 'all' | Kind

const BUBBLE_COLORS: ColorName[] = ['pink', 'tangerine', 'sun', 'jade', 'azure', 'violet']
const BUBBLE = 60 // bubble size in px
const GAP = 84 // how close two bubbles may sit

/** A photo taken in this city, from the most relevant visit that has one. */
function cityPhoto(group: CityGroup, media: Media[]): Media | null {
  for (const v of group.visits) {
    const own = mediaForCity(v.moment, v.city, media)
    const pick = own.find((x) => x.id === v.moment.cover_id && x.kind === 'photo') ?? own.find((x) => x.kind === 'photo')
    if (pick) return pick
  }
  return null
}

/** Nudges bubbles apart so neighbouring cities (Kyoto and Osaka, say) don't sit on top of each other. */
function spread(anchors: ([number, number] | null)[], w: number, h: number): ([number, number] | null)[] {
  const pos = anchors.map((a) => (a ? ([a[0], a[1] - BUBBLE * 0.75] as [number, number]) : null))
  for (let step = 0; step < 80; step++) {
    for (let i = 0; i < pos.length; i++) {
      for (let j = i + 1; j < pos.length; j++) {
        const a = pos[i]
        const b = pos[j]
        if (!a || !b) continue
        let dx = b[0] - a[0]
        let dy = b[1] - a[1]
        const dist = Math.hypot(dx, dy)
        if (dist >= GAP) continue
        if (dist < 0.01) {
          dx = 1
          dy = 0.3
        }
        const push = (GAP - dist) / 2 / Math.max(dist, 0.01)
        a[0] -= dx * push
        a[1] -= dy * push
        b[0] += dx * push
        b[1] += dy * push
      }
    }
    for (const p of pos) {
      if (!p) continue
      p[0] = Math.max(BUBBLE * 0.7, Math.min(w - BUBBLE * 0.7, p[0]))
      p[1] = Math.max(BUBBLE * 0.6, Math.min(h - BUBBLE * 0.95, p[1]))
    }
  }
  return pos
}

/** A trip's own cover photo, or the scene drawn from the words in its title and story. */
export function tripPicture(m: Moment, media: Media[]): string {
  const cover = coverOf(m, media)
  return (cover && (cover.thumb_url || (cover.kind === 'photo' ? cover.url : ''))) || themeFor(m).image
}

function CountryCard({ group, media }: { group: CountryGroup; media: Media[] }) {
  const [openKey, setOpenKey] = useState<string | null>(null)
  const open = group.cities.find((c) => c.key === openKey) ?? null
  const points = useMemo(() => group.cities.map((c): [number, number] => [c.lng, c.lat]), [group.cities])
  const nights = group.cities.reduce((n, c) => n + c.visits.filter((v) => !v.upcoming).reduce((k, v) => k + cityNights(v.city), 0), 0)
  const layout = (ctx: MapContext) => {
    const anchors = group.cities.map((c) => ctx.project([c.lng, c.lat]))
    return { anchors, spots: spread(anchors, ctx.w, ctx.h) }
  }

  return (
    <section className="country" aria-label={group.name}>
      <div className="country-map">
        <MiniMap
          country={group.name}
          points={points}
          minSpanKm={160}
          margin={0.2}
          label={`Map of ${group.name} with ${plural(group.cities.length, 'city', 'cities')}`}
          overlay={(ctx) => {
            const { spots } = layout(ctx)
            return group.cities.map((c, i) => {
              const at = spots[i]
              if (!at) return null
              const photo = cityPhoto(c, media)
              const soon = c.visits.some((v) => v.upcoming)
              const color = BUBBLE_COLORS[hashStr(c.key) % BUBBLE_COLORS.length]
              return (
                <button
                  key={c.key}
                  type="button"
                  className={`city-bubble ${soon ? 'is-soon' : ''} ${openKey === c.key ? 'is-open' : ''}`}
                  style={{ left: at[0], top: at[1] }}
                  onClick={() => setOpenKey(openKey === c.key ? null : c.key)}
                  aria-expanded={openKey === c.key}
                  aria-label={`${c.name}: ${plural(c.visits.length, 'visit')}${soon ? ', one coming up' : ''}. Open city card`}
                >
                  <span className={`city-bubble-pic bg-${color}`}>{photo ? <img src={photo.thumb_url || photo.url} alt="" /> : <span>{c.name.slice(0, 1)}</span>}</span>
                  <span className="city-bubble-name">{c.name}</span>
                </button>
              )
            })
          }}
        >
          {(ctx) => {
            const { anchors, spots } = layout(ctx)
            return (
              <>
                {anchors.map((a, i) => {
                  const b = spots[i]
                  if (!a || !b) return null
                  return (
                    <g key={group.cities[i].key}>
                      <line className="mm-leader" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
                      <circle className="mm-city" cx={a[0]} cy={a[1]} r={4.5} />
                    </g>
                  )
                })}
              </>
            )
          }}
        </MiniMap>
      </div>

      <div className="country-panel">
        {open ? (
          <CitySummary group={open} country={group.name} media={media} onBack={() => setOpenKey(null)} />
        ) : (
          <>
            <h2 className="country-name">{group.name}</h2>
            <ul className="chips country-chips">
              <li className="chip chip-tint">{plural(group.moments.length, 'trip')}</li>
              <li className="chip chip-tint">{plural(group.cities.length, 'city', 'cities')}</li>
              {nights > 0 && <li className="chip chip-tint">{plural(nights, 'night')}</li>}
              {group.upcoming > 0 && <li className="chip chip-sun">{group.upcoming} coming up</li>}
            </ul>
            <p className="country-hint">Pick a city on the map to open its card.</p>
            <ul className="country-cities">
              {group.cities.map((c) => (
                <li key={c.key}>
                  <button type="button" className="chip-btn chip-btn-line" onClick={() => setOpenKey(c.key)}>
                    {c.name}
                  </button>
                </li>
              ))}
            </ul>
            <ul className="country-trips">
              {group.moments.map((m) => {
                const here = m.cities.filter((c) => (c.country || m.country) === group.name || group.cities.some((g) => g.visits.some((v) => v.city.id === c.id)))
                return (
                  <li key={m.id}>
                    <Link to={`moments/${m.id}`} className="country-trip">
                      <img className="country-trip-pic" src={tripPicture(m, media)} alt="" loading="lazy" />
                      <span className="country-trip-title">{m.title}</span>
                      <span className="country-trip-meta">
                        <span className="date-chip">
                          <Icon name="calendar" size={14} /> {fmtRange(m.start_date, m.end_date)}
                        </span>
                        {isUpcoming(m) ? <span className="soon-tag">in {daysUntil(m.start_date)} days</span> : null}
                        <ToBookTag moment={m} />
                      </span>
                      <span className="country-trip-cities">{here.map((c) => c.name).join(', ')}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </div>
    </section>
  )
}

/** The city card that opens from the country map: every visit, how you got there, what is on the list. */
function CitySummary({ group, country, media, onBack }: { group: CityGroup; country: string; media: Media[]; onBack: () => void }) {
  const photo = cityPhoto(group, media)
  const lead = group.visits[0]
  return (
    <div className="citycard">
      <button type="button" className="back back-btn" onClick={onBack}>
        All of {country}
      </button>
      <div className={`citycard-top ${photo ? 'has-photo' : `bg-${BUBBLE_COLORS[hashStr(group.key) % BUBBLE_COLORS.length]}`}`}>
        {photo && <img src={photo.url} alt="" />}
        <h2>{group.name}</h2>
      </div>
      {lead.city.note && <p className="citycard-note">{lead.city.note}</p>}
      <WeatherStrip lat={lead.city.lat} lng={lead.city.lng} start={lead.city.arrive} end={lead.city.leave} />
      <ul className="citycard-visits">
        {group.visits.map(({ moment, city, upcoming }) => {
          const nights = cityNights(city)
          return (
            <li key={city.id} className="citycard-visit">
              <p className="citycard-visit-head">
                <span className="date-chip">
                  <Icon name="calendar" size={14} /> {fmtRange(city.arrive, city.leave === city.arrive ? null : city.leave)}
                </span>
                {upcoming ? <span className="soon-tag">in {daysUntil(city.arrive)} days</span> : nights > 0 ? <span className="city-nights">{plural(nights, 'night')}</span> : null}
              </p>
              <p className="citycard-trip">{moment.title}</p>
              {city.transports.map((t) => {
                const m = modeOf(t.mode)
                const took = duration(t.depart, t.arrive)
                return (
                  <p key={t.id} className={`citycard-line c-${m.color}`}>
                    <span className="citycard-dot">
                      <Icon name={m.icon} size={14} />
                    </span>
                    {m.label} from {t.from_name}
                    {took ? `, ${took}` : ''}
                  </p>
                )
              })}
              {staysForCity(moment, city).map((st) => (
                <p key={st.id} className="citycard-line c-violet">
                  <span className="citycard-dot">
                    <Icon name="bed" size={14} />
                  </span>
                  {upcoming ? 'Staying at' : 'Stayed at'} {st.name}
                  {nightsOf(st) > 0 ? `, ${plural(nightsOf(st), 'night')}` : ''}
                </p>
              ))}
              {city.spots.length > 0 && (
                <p className="citycard-line c-jade">
                  <span className="citycard-dot">
                    <Icon name="star" size={14} />
                  </span>
                  {city.spots.slice(0, 4).map((s) => s.name).join(', ')}
                  {city.spots.length > 4 ? ` and ${city.spots.length - 4} more` : ''}
                </p>
              )}
              <Link to={`moments/${moment.id}/${city.id}`} className="btn btn-quiet">
                {upcoming ? 'Open in the planner' : 'Open in the trip'}
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function Moments() {
  const { moments, media } = useStore()
  const [filter, setFilter] = useState<Filter>('all')
  const [adding, setAdding] = useState(false)

  const shown = useMemo(() => moments.filter((m) => filter === 'all' || m.kind === filter), [moments, filter])
  const groups = useMemo(() => byCountry(shown), [shown])

  return (
    <div className="page moments">
      <header className="page-head">
        <div>
          <h1>Trips by country</h1>
          <p className="lede">Each country is a map. Pick a city on it to open its card.</p>
        </div>
        <div className="page-head-actions">
          <Segmented<Filter>
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[{ value: 'all', label: 'Everything' }, { value: 'trip', label: 'Trips' }, { value: 'celebration', label: 'Celebrations' }]}
          />
          <PdfTripButton />
          <button type="button" className="btn" onClick={() => setAdding(true)}>
            <Icon name="plus" size={16} /> Add a trip
          </button>
        </div>
      </header>

      {groups.length === 0 && (
        <div className="empty">
          <p>{moments.length ? 'Nothing of that kind yet.' : 'No trips yet. Add your first one, past or planned, then fill in the cities, transport and photos.'}</p>
        </div>
      )}

      <div className="country-list">
        {groups.map((g) => (
          <CountryCard key={g.key} group={g} media={media} />
        ))}
      </div>

      {adding && <MomentForm onClose={() => setAdding(false)} onSaved={(m) => go(`moments/${m.id}`)} />}
    </div>
  )
}

/** Flights in their order, with the same flight taken by each of you (same number, airports and departure) put together. */
function sameFlights(flights: Flight[]): Flight[][] {
  const groups = new Map<string, Flight[]>()
  for (const f of flights) {
    // A flight with no number or no time yet is not assumed to be the same as another.
    const key = f.number && f.depart ? `${f.number}|${f.from}|${f.to}|${f.depart}` : f.id
    groups.set(key, [...(groups.get(key) ?? []), f])
  }
  // Two records for the same person, or one already marked "both", are not a pair to merge.
  return [...groups.values()].flatMap((g) => (new Set(g.map((f) => f.who)).size === g.length && !g.some((f) => f.who === 'both') ? [g] : g.map((f) => [f])))
}

/** "3 to book" on a trip's card, when the trip is still ahead and not everything on it is booked. */
function ToBookTag({ moment }: { moment: Moment }) {
  const n = useToBookCount(moment)
  return n ? <span className="trip-tobook">{n} to book</span> : null
}

export function MomentDetail({ id, cityId }: { id: string; cityId?: string }) {
  const { moments, media, deleteMoment, say } = useStore()
  const moment = moments.find((m) => m.id === id)
  const [editing, setEditing] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [flightForm, setFlightForm] = useState<Flight | 'new' | 'ticket' | null>(null)

  const items = useMemo(
    () => media.filter((x) => x.moment_id === id).sort((a, b) => (a.taken_on ?? '').localeCompare(b.taken_on ?? '') || a.created_at.localeCompare(b.created_at)),
    [media, id],
  )

  if (!moment) {
    return (
      <div className="page">
        <div className="empty">
          <p>This trip doesn’t exist any more.</p>
          <Link to="moments" className="btn btn-quiet">
            Back to all trips
          </Link>
        </div>
      </div>
    )
  }

  const remove = async () => {
    try {
      await deleteMoment(moment.id)
      say('Trip deleted')
      go('moments')
    } catch (e) {
      say(e instanceof Error ? e.message : 'Could not delete')
    }
  }

  const upcoming = isUpcoming(moment)
  const status = countdownLabel(moment)
  const length = moment.end_date ? daysBetween(moment.start_date, moment.end_date) + 1 : 1
  const photos = items.filter((x) => x.kind === 'photo').length
  const videos = items.length - photos
  const cover = coverOf(moment, media)
  const art = themeFor(moment)
  const photo = cover ? (cover.kind === 'photo' ? cover.url : cover.thumb_url) : ''
  const backdrop = photo || art.image

  return (
    <div className="page detail">
      <Link to="moments" className="back">
        All trips
      </Link>

      <header className={`detail-hero has-photo ${photo ? '' : 'has-art'}`} title={photo ? undefined : `Background drawn from the trip's words: ${THEME_NAMES[art.theme]}. A cover photo replaces it.`}>
        <img className="detail-hero-photo" src={backdrop} alt="" />
        <div className="detail-hero-text">
          <p className="detail-kind">
            {moment.kind === 'trip' ? 'Trip' : 'Celebration'} in {moment.place}
            {moment.country ? `, ${moment.country}` : ''}
          </p>
          <h1>{moment.title}</h1>
          <ul className="chips">
            <li className="chip chip-ink">
              <Icon name="calendar" size={15} /> {fmtRange(moment.start_date, moment.end_date)}
            </li>
            <li className="chip">{plural(length, 'day')}</li>
            {status && <li className="chip chip-white">{status}</li>}
          </ul>
          {moment.story && <p className="moment-story">{moment.story}</p>}
        </div>
        <div className="detail-actions">
          <button type="button" className="chip-btn" onClick={() => setEditing(true)}>
            <Icon name="pencil" size={14} /> Edit
          </button>
          {(moment.end_date ?? moment.start_date) >= todayStr() && (
            <button type="button" className="chip-btn" onClick={() => openCalendar(moment.id)}>
              <Icon name="calendar" size={14} /> Add to calendar
            </button>
          )}
          {confirming ? (
            <>
              <button type="button" className="chip-btn chip-btn-danger" onClick={remove}>
                Delete trip and its {plural(items.length, 'file')}
              </button>
              <button type="button" className="chip-btn" onClick={() => setConfirming(false)}>
                Keep it
              </button>
            </>
          ) : (
            <button type="button" className="chip-btn" onClick={() => setConfirming(true)}>
              <Icon name="trash" size={14} /> Delete
            </button>
          )}
        </div>
      </header>

      <JourneyCard moment={moment} />

      <section className="plan plan-flights">
        <div className="plan-head">
          <h2>
            <span className="plan-icon bg-azure">
              <Icon name="plane" size={20} />
            </span>
            Flights
            {moment.flights.length > 0 && <span className="plan-count">{sameFlights(moment.flights).length}</span>}
          </h2>
          <div className="plan-actions">
            <button type="button" className="btn btn-quiet" onClick={() => setFlightForm('ticket')}>
              <Icon name="ticket" size={16} /> From a ticket PDF
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => setFlightForm('new')}>
              <Icon name="plus" size={16} /> Add a flight
            </button>
          </div>
        </div>
        <FlightsToBook
          moment={moment}
          onAdd={() => setFlightForm('new')}
          empty={moment.flights.length === 0 ? <p className="plan-empty">{upcoming ? 'No flights yet. Add them when you book.' : 'No flights logged for this trip.'}</p> : null}
        />
        {moment.flights.length === 0 ? null : (
          <div className="pass-grid">
            {sameFlights(moment.flights).map((group) => (
              <BoardingPass key={group[0].id} flights={group} onEdit={(f) => setFlightForm(f)} />
            ))}
          </div>
        )}
      </section>

      <BookingCheck moment={moment} />

      <CityPlanner moment={moment} focusCity={cityId} />

      <section className="plan gallery-wrap">
        <div className="plan-head">
          <h2>
            <span className="plan-icon bg-pink">
              <Icon name="frames" size={20} />
            </span>
            Photos and videos
            {items.length > 0 && <span className="plan-count">{[photos ? plural(photos, 'photo') : '', videos ? plural(videos, 'video') : ''].filter(Boolean).join(', ')}</span>}
          </h2>
        </div>
        <Uploader target={{ moment_id: moment.id }} />
        <div className="insta-grid">
          {items.map((x, i) => (
            <button key={x.id} type="button" className="insta" onClick={() => setOpen(i)} aria-label={x.caption ? `Open: ${x.caption}` : 'Open and add a description'}>
              {x.kind === 'video' && !x.thumb_url ? <video src={x.url} muted playsInline preload="metadata" /> : <img src={x.thumb_url || x.url} alt="" loading="lazy" />}
              {x.kind === 'video' && (
                <span className="insta-play">
                  <Icon name="play" size={18} />
                </span>
              )}
              <span className="insta-over">
                <span className={x.caption ? 'insta-caption' : 'insta-caption is-empty'}>{x.caption || 'Add a description'}</span>
                {x.taken_on && <span className="insta-date">{fmtDate(x.taken_on)}</span>}
              </span>
            </button>
          ))}
        </div>
      </section>

      {editing && <MomentForm moment={moment} onClose={() => setEditing(false)} />}
      {flightForm && <FlightForm moment={moment} flight={typeof flightForm === 'string' ? undefined : flightForm} startWithTicket={flightForm === 'ticket'} onClose={() => setFlightForm(null)} />}
      {open != null && items[open] && <Lightbox items={items} index={open} onIndex={setOpen} onClose={() => setOpen(null)} moment={moment} />}
    </div>
  )
}
