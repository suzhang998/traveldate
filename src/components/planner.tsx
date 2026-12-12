import { calendarOffer } from './calendar'
import { BookedField, CityToBook } from './bookcheck'
import { rideBooked } from '../lib/bookings'
import { Logo } from './logo'
import { brandIn } from '../lib/brands'
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { CityStop, Media, Mode, Moment, Spot, SpotKind, Stay, Transport } from '../lib/types'
import { useStore } from '../lib/store'
import { MODES, cityNights, duration, legFrom, mediaForCity, modeOf, staysForCity } from '../lib/cities'
import { findPlacePic, type PlacePic } from '../lib/placePics'
import { SPOT_KINDS } from '../lib/colors'
import { countryAt, haversineKm, searchPlaces, searchSpots, type PlaceHit, type SpotHit } from '../lib/geo'
import { describe, getWeather, sampleWeather, type Sky, type Weather } from '../lib/weather'
import { addDays, fmtRange, fmtShort, parseDate, plural, timeOf, todayStr, uid } from '../lib/util'
import { MiniMap, type MapContext } from './MiniMap'
import { StayCard, StayForm, useLoop } from './trip'
import { Icon, Modal } from './ui'
import { Lightbox } from './Lightbox'

const StreetMap = lazy(() => import('./StreetMap'))

const lerp = (a: [number, number], b: [number, number], t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2)
const clamp01 = (t: number) => Math.max(0, Math.min(1, t))

/* ───────── Weather ───────── */

export function SkyIcon({ sky }: { sky: Sky }) {
  const cloud = <path d="M9 22.500a5 5 0 0 1 .600-9.960A6.500 6.500 0 0 1 22 14a4.300 4.300 0 0 1 .500 8.500z" />
  return (
    <svg className={`sky sky-${sky}`} viewBox="0 0 30 30" width="30" height="30" aria-hidden="true">
      {(sky === 'sun' || sky === 'partly') && (
        <g className="sky-sun" transform={sky === 'partly' ? 'translate(5 -3) scale(0.8)' : undefined}>
          <circle cx="15" cy="15" r="5.500" />
          <path d="M15 4.500v3M15 22.500v3M4.500 15h3M22.500 15h3M7.600 7.600l2.100 2.100M20.300 20.300l2.100 2.100M22.400 7.600l-2.100 2.100M9.700 20.300l-2.100 2.100" />
        </g>
      )}
      {sky !== 'sun' && <g className="sky-cloud" transform={sky === 'partly' ? 'translate(-2 3) scale(0.9)' : sky === 'cloud' || sky === 'fog' ? undefined : 'translate(0 -3)'}>{cloud}</g>}
      {sky === 'fog' && <path className="sky-fog" d="M6 25.500h18M9 28h12" />}
      {sky === 'rain' && <path className="sky-rain" d="M10.500 22.500l-1.500 4M15.500 22.500l-1.500 4M20.500 22.500l-1.500 4" />}
      {sky === 'snow' && (
        <g className="sky-snow">
          <circle cx="10" cy="24" r="1.400" />
          <circle cx="15.500" cy="26.500" r="1.400" />
          <circle cx="21" cy="24" r="1.400" />
        </g>
      )}
      {sky === 'storm' && <path className="sky-bolt" d="M16.500 19.500l-4 5.500h3.500l-1.500 4 5-6h-3.500z" />}
    </svg>
  )
}

const WEATHER_LABEL: Record<Weather['kind'], string> = {
  forecast: 'Forecast',
  actual: 'How the weather was',
  typical: 'Typical weather for these dates (taken from last year)',
  sample: 'Sample weather (this preview cannot reach the forecast service)',
}

/** Day-by-day weather for a place: the forecast when it exists, past weather otherwise. */
export function WeatherStrip({ lat, lng, start, end }: { lat: number; lng: number; start: string; end: string }) {
  const { mode } = useStore()
  const [state, setState] = useState<{ data: Weather | null; error: boolean }>({ data: null, error: false })

  useEffect(() => {
    let live = true
    setState({ data: null, error: false })
    getWeather(lat, lng, start, end)
      .then((data) => live && setState({ data, error: false }))
      .catch(() => {
        if (!live) return
        // The demo has no network in some previews, so it falls back to labelled sample weather.
        setState(mode === 'demo' ? { data: sampleWeather(lat, lng, start, end), error: false } : { data: null, error: true })
      })
    return () => {
      live = false
    }
  }, [lat, lng, start, end, mode])

  if (state.error) return <p className="weather-note">The weather service can’t be reached right now.</p>
  if (!state.data) return <p className="weather-note" aria-busy="true">Checking the weather</p>
  const w = state.data
  const past = w.kind === 'actual' || w.kind === 'typical'
  return (
    <div className={`weather weather-${w.kind}`}>
      <p className="weather-label">
        {WEATHER_LABEL[w.kind]}
        {w.partial ? '. It reaches 16 days ahead; the later days appear as the trip gets closer.' : ''}
      </p>
      <ol className="weather-days">
        {w.days.map((d) => {
          const sky = describe(d.code)
          const date = parseDate(d.date)
          return (
            <li key={d.date} title={sky.label}>
              <span className="weather-day">{fmtShort(d.date).slice(0, 3)}</span>
              <span className="weather-date">{date.getDate()}</span>
              <SkyIcon sky={sky.sky} />
              <span className="sr-only">{sky.label}</span>
              <span className="weather-hi">{d.hi != null ? `${Math.round(d.hi)}°` : ''}</span>
              <span className="weather-lo">{d.lo != null ? `${Math.round(d.lo)}°` : ''}</span>
              <span className="weather-rain">{d.rain == null ? '' : past ? (d.rain >= 0.5 ? `${Math.round(d.rain)} mm` : 'dry') : `${Math.round(d.rain)}%`}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/* ───────── Mini maps ───────── */

/** The country, the trip's cities, and the journeys into one city flying, rolling or sailing in. */
export function LegMap({ moment, city }: { moment: Moment; city: CityStop }) {
  const [nonce, setNonce] = useState(0)
  const legs = useMemo(() => city.transports.map((t) => ({ t, from: legFrom(t) })).filter((x): x is { t: Transport; from: [number, number] } => !!x.from), [city.transports])
  const progress = useLoop(2600 + legs.length * 600, 2200, nonce)
  const here: [number, number] = [city.lng, city.lat]
  const points = useMemo<[number, number][]>(() => [...moment.cities.map((c): [number, number] => [c.lng, c.lat]), ...legs.map((l) => l.from)], [moment.cities, legs])

  return (
    <button type="button" className="mapcard" onClick={() => setNonce((n) => n + 1)} aria-label={`Map of the way to ${city.name}. Press to replay.`}>
      <MiniMap country={city.country} fit="points" points={points} minSpanKm={220} margin={0.2} label={`${city.name} in ${city.country}`}>
        {({ project }: MapContext) => {
          const stops = moment.cities.map((c) => ({ c, xy: project([c.lng, c.lat]) })).filter((s) => s.xy)
          const to = project(here)
          return (
            <>
              {stops.length > 1 && <polyline className="mm-order" points={stops.map((s) => s.xy!.join(',')).join(' ')} />}
              {legs.map((leg, i) => {
                const a = project(leg.from)
                if (!a || !to) return null
                const t = ease(clamp01((progress - i / legs.length) * legs.length))
                const at = lerp(a, to, t)
                const m = modeOf(leg.t.mode)
                return (
                  <g key={leg.t.id} className={`c-${m.color}`}>
                    <line className="mm-ghost" x1={a[0]} y1={a[1]} x2={to[0]} y2={to[1]} />
                    <line className="mm-trail-case" x1={a[0]} y1={a[1]} x2={at[0]} y2={at[1]} />
                    <line className="mm-trail" x1={a[0]} y1={a[1]} x2={at[0]} y2={at[1]} />
                    <circle className="mm-from" cx={a[0]} cy={a[1]} r={4} />
                    {!moment.cities.some((c) => Math.abs(c.lat - leg.from[1]) < 0.02 && Math.abs(c.lng - leg.from[0]) < 0.02) && (
                      <text className="mm-label mm-label-small" x={a[0]} y={a[1] + 16} textAnchor="middle">
                        {leg.t.from_name}
                      </text>
                    )}
                    {t > 0 && t < 1 && (
                      <g transform={`translate(${at[0]},${at[1]})`}>
                        <circle className="mm-vehicle" r={12} />
                        <g transform="translate(-8,-8)">
                          <Icon name={m.icon} size={16} />
                        </g>
                      </g>
                    )}
                  </g>
                )
              })}
              {stops.map(({ c, xy }) => {
                const active = c.id === city.id
                return (
                  <g key={c.id} transform={`translate(${xy![0]},${xy![1]})`}>
                    {active && <circle className="mm-pulse" r={12} />}
                    <circle className={active ? 'mm-city is-active' : 'mm-city'} r={active ? 6.500 : 4.500} />
                    <text className={active ? 'mm-label' : 'mm-label mm-label-small'} y={active ? -13 : -9} textAnchor="middle">
                      {c.name}
                    </text>
                  </g>
                )
              })}
            </>
          )
        }}
      </MiniMap>
      <span className="mapcard-hint">
        <Icon name="replay" size={13} /> Replay
      </span>
    </button>
  )
}

const RINGS_KM = [0.5, 1, 2, 5, 10, 20, 50]

/** The places in a city as numbered pins, joined in list order, with distance rings from the centre. */
export function PlacesMap({ city, hot, onHot }: { city: CityStop; hot: string | null; onHot: (id: string | null) => void }) {
  const [nonce, setNonce] = useState(0)
  const pins = useMemo(() => city.spots.map((s, i) => ({ s, n: i + 1 })).filter((x) => x.s.lat != null && x.s.lng != null), [city.spots])
  const progress = useLoop(1400 + pins.length * 500, 3200, nonce)
  const points = useMemo<[number, number][]>(() => [[city.lng, city.lat], ...pins.map((p): [number, number] => [p.s.lng!, p.s.lat!])], [city.lng, city.lat, pins])
  // The street map is the default; the sketch is one press away, and takes over if the map service is out of reach.
  const [street, setStreet] = useState(import.meta.env.MODE !== 'singlefile')
  const [note, setNote] = useState('')
  const centre = useMemo<[number, number]>(() => [city.lng, city.lat], [city.lng, city.lat])
  const streetPins = useMemo(
    () => pins.map((p) => ({ id: p.s.id, label: String(p.n), name: p.s.name, note: p.s.note, color: (SPOT_KINDS.find((k) => k.value === p.s.kind) ?? SPOT_KINDS[0]).color, lng: p.s.lng!, lat: p.s.lat! })),
    [pins],
  )
  const swap = (
    <button type="button" className="mapcard-switch" onClick={() => { setNote(''); setStreet((v) => !v) }} aria-pressed={street}>
      <Icon name={street ? 'pencil' : 'globe'} size={13} /> {street ? 'Sketch map' : 'Street map'}
    </button>
  )

  if (street) {
    return (
      <div className="mapcard mapcard-places mapcard-street">
        <Suspense fallback={<p className="mapcard-empty">Loading the street map</p>}>
          <StreetMap
            centre={centre}
            pins={streetPins}
            hot={hot}
            onHot={onHot}
            onFail={() => {
              setStreet(false)
              setNote(import.meta.env.MODE === 'singlefile' ? 'This preview can’t reach the street map service. It works on the live site.' : 'The street map can’t be reached right now.')
            }}
          />
        </Suspense>
        {swap}
      </div>
    )
  }

  return (
    <div className="mapcard mapcard-places">
      {swap}
      {note && <p className="mapcard-note" role="status">{note}</p>}
      <MiniMap country={undefined} points={points} minSpanKm={3} margin={0.18} label={`Places in ${city.name}`}>
        {({ project, scale, w, h }: MapContext) => {
          const centre = project([city.lng, city.lat])
          const xy = pins.map((p) => project([p.s.lng!, p.s.lat!]))
          const reach = Math.min(w, h) * 0.46
          const rings = RINGS_KM.filter((km) => (km * 1000) / scale <= reach && (km * 1000) / scale >= 22).slice(-2)
          const d = xy.filter(Boolean).map((p, i) => `${i ? 'L' : 'M'}${p![0].toFixed(1)} ${p![1].toFixed(1)}`).join(' ')
          return (
            <>
              {centre &&
                rings.map((km) => (
                  <g key={km}>
                    <circle className="mm-ring" cx={centre[0]} cy={centre[1]} r={(km * 1000) / scale} />
                    <text className="mm-ring-label" x={centre[0]} y={centre[1] - (km * 1000) / scale - 3} textAnchor="middle">
                      {km} km
                    </text>
                  </g>
                ))}
              {centre && (
                <g transform={`translate(${centre[0]},${centre[1]})`}>
                  <rect className="mm-centre" x={-4} y={-4} width={8} height={8} />
                  <text className="mm-label mm-label-small" y={17} textAnchor="middle">
                    {city.name} centre
                  </text>
                </g>
              )}
              {xy.length > 1 && <path className="mm-walk" d={d} pathLength={1} style={{ strokeDashoffset: 1 - clamp01(progress * 1.15) }} />}
              {pins.map((p, i) => {
                const at = xy[i]
                if (!at) return null
                const shown = progress >= (i / Math.max(1, pins.length)) * 0.85
                const kind = SPOT_KINDS.find((k) => k.value === p.s.kind) ?? SPOT_KINDS[0]
                const active = hot === p.s.id
                return (
                  <g
                    key={p.s.id}
                    className={`mm-pin c-${kind.color} ${shown ? 'is-in' : ''} ${active ? 'is-hot' : ''}`}
                    transform={`translate(${at[0]},${at[1]})`}
                    onPointerEnter={() => onHot(p.s.id)}
                    onPointerLeave={() => onHot(null)}
                    onClick={() => onHot(active ? null : p.s.id)}
                  >
                    <g className="mm-pin-body">
                      <circle r={active ? 14 : 11} />
                      <text y={4} textAnchor="middle">
                        {p.n}
                      </text>
                    </g>
                    {active && (
                      <text className="mm-label" y={-20} textAnchor="middle">
                        {p.s.name}
                      </text>
                    )}
                  </g>
                )
              })}
            </>
          )
        }}
      </MiniMap>
      {pins.length === 0 && <p className="mapcard-empty">Places you find on the map show up here as numbered pins.</p>}
      {pins.length > 0 && (
        <button type="button" className="mapcard-hint" onClick={() => setNonce((n) => n + 1)}>
          <Icon name="replay" size={13} /> Replay
        </button>
      )}
    </div>
  )
}

/* ───────── A picture for each place ───────── */

const KIND_ICON: Record<SpotKind, string> = { sight: 'pin', food: 'cake', nature: 'globe', culture: 'frames', night: 'star', other: 'heart' }

/**
 * The small picture beside a place: your own photo if you picked one, otherwise a real photo
 * of the place from Wikipedia, otherwise a plain tile in the place's color.
 */
function PlaceThumb({ spot, city, own, onOpen }: { spot: Spot; city: CityStop; own: Media | null; onOpen: (m: Media) => void }) {
  const [web, setWeb] = useState<PlacePic | null>(null)
  const [broken, setBroken] = useState(false)

  useEffect(() => {
    setWeb(null)
    setBroken(false)
    if (own || !spot.web_pic) return
    let live = true
    findPlacePic(spot.name, city.name)
      .then((pic) => live && setWeb(pic))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [own, spot.web_pic, spot.name, city.name])

  if (own) {
    return (
      <button type="button" className="place-pic" onClick={() => onOpen(own)} aria-label={`Open your photo of ${spot.name}`}>
        <img src={own.thumb_url || own.url} alt="" loading="lazy" />
      </button>
    )
  }
  if (web && !broken) {
    return (
      <a className="place-pic is-web" href={web.page} target="_blank" rel="noreferrer" title={`Photo from ${web.source}: ${web.title}${web.credit ? `, by ${web.credit}` : ''}. Open its page for the author and licence.`}>
        <img src={web.url} alt={`${spot.name}, from ${web.source}`} loading="lazy" onError={() => setBroken(true)} />
        <span className="place-pic-src">{web.source === 'Wikimedia Commons' ? 'Commons' : web.source}</span>
      </a>
    )
  }
  return (
    <span className="place-pic is-blank" aria-hidden="true">
      <Icon name={KIND_ICON[spot.kind]} size={24} />
    </span>
  )
}

/* ───────── One city ───────── */

function rideWhen(t: Transport): string {
  if (!t.depart) return 'Time not set yet'
  const day = fmtShort(t.depart)
  const from = timeOf(t.depart)
  const to = timeOf(t.arrive)
  const took = duration(t.depart, t.arrive)
  return `${day}, ${from}${to ? ` to ${to}` : ''}${took ? ` (${took})` : ''}`
}

export function CityCard({ moment, city, index, focused }: { moment: Moment; city: CityStop; index: number; focused: boolean }) {
  const { saveMoment, say, media } = useStore()
  const [hot, setHot] = useState<string | null>(null)
  const [openPic, setOpenPic] = useState<Media | null>(null)
  const [cityForm, setCityForm] = useState(false)
  const [rideForm, setRideForm] = useState<Transport | 'new' | null>(null)
  const [spotForm, setSpotForm] = useState<Spot | 'new' | null>(null)
  const [stayForm, setStayForm] = useState<Stay | 'new' | null>(null)
  const stays = useMemo(() => staysForCity(moment, city), [moment, city])
  const upcoming = city.arrive > todayStr()
  const nights = cityNights(city)

  useEffect(() => {
    if (focused) document.getElementById(`city-${city.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [focused, city.id])

  const toggle = async (spot: Spot) => {
    try {
      await saveMoment({ ...moment, cities: moment.cities.map((c) => (c.id === city.id ? { ...c, spots: c.spots.map((s) => (s.id === spot.id ? { ...s, done: !s.done } : s)) } : c)) })
    } catch (e) {
      say(e instanceof Error ? e.message : 'Could not save')
    }
  }

  return (
    <article className={`city ${focused ? 'is-focused' : ''}`} id={`city-${city.id}`}>
      <header className="city-head">
        <span className="city-no">{index + 1}</span>
        <div className="city-title">
          <h3>{city.name}</h3>
          <p>
            <span className="date-chip">
              <Icon name="calendar" size={14} /> {fmtRange(city.arrive, city.leave === city.arrive ? null : city.leave)}
            </span>
            {nights > 0 && <span className="city-nights">{plural(nights, 'night')}</span>}
          </p>
        </div>
        <button type="button" className="chip-btn chip-btn-line" onClick={() => setCityForm(true)}>
          <Icon name="pencil" size={14} /> Edit city
        </button>
      </header>
      {city.note && <p className="city-note">{city.note}</p>}
      <CityToBook moment={moment} cityId={city.id} cityName={city.name} onAdd={(kind) => (kind === 'stay' ? setStayForm('new') : kind === 'ride' ? setRideForm('new') : setSpotForm('new'))} />
      <WeatherStrip lat={city.lat} lng={city.lng} start={city.arrive} end={city.leave} />

      <div className="city-row">
        <div className="city-col">
          <div className="city-sub">
            <h4>{upcoming ? 'Getting there' : 'How we got there'}</h4>
            <button type="button" className="chip-btn chip-btn-line" onClick={() => setRideForm('new')}>
              <Icon name="plus" size={14} /> Add train, bus or other
            </button>
          </div>
          {city.transports.length === 0 && <p className="plan-empty">No transport added. Add the train, bus, ferry or drive that brings you to {city.name}.</p>}
          <ul className="rides">
            {city.transports.map((t) => {
              const m = modeOf(t.mode)
              return (
                <li key={t.id} className={`ride c-${m.color}`}>
                  <span className="ride-icon" aria-hidden="true">
                    <Icon name={m.icon} size={20} />
                  </span>
                  <div className="ride-text">
                    <p className="ride-route">
                      {t.from_name || 'Somewhere'} to {city.name}
                      <span className="ride-mode">{m.label}</span>
                    </p>
                    <p className="ride-when">{rideWhen(t)}</p>
                    {(t.operator || t.number) && (
                      <p className="ride-service">
                        {brandIn(t.operator) && <Logo domain={brandIn(t.operator)!.domain} name={t.operator} size={18} />}
                        {[t.operator, t.number].filter(Boolean).join(', ')}
                      </p>
                    )}
                    {(t.seat || t.confirmation) && <p className="ride-service">{[t.seat && `Seat ${t.seat}`, t.confirmation && `Ref ${t.confirmation}`].filter(Boolean).join(', ')}</p>}
                    {t.note && <p className="ride-note">{t.note}</p>}
                  </div>
                  <button type="button" className="icon-btn" onClick={() => setRideForm(t)} aria-label={`Edit the ${m.label.toLowerCase()} from ${t.from_name}`}>
                    <Icon name="pencil" size={16} />
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
        <LegMap moment={moment} city={city} />
      </div>

      <div className="city-stays">
        <div className="city-sub">
          <h4>{upcoming ? 'Where we are staying' : 'Where we stayed'}</h4>
          <button type="button" className="chip-btn chip-btn-line" onClick={() => setStayForm('new')}>
            <Icon name="plus" size={14} /> Add a stay
          </button>
        </div>
        {stays.length === 0 ? (
          <p className="plan-empty">{upcoming ? `Nowhere booked in ${city.name} yet.` : `No stay logged for ${city.name}.`}</p>
        ) : (
          <div className="stay-list">
            {stays.map((st) => (
              <StayCard key={st.id} stay={st} onEdit={() => setStayForm(st)} own={(st.photo_id && media.find((x) => x.id === st.photo_id)) || null} onOpen={setOpenPic} />
            ))}
          </div>
        )}
      </div>

      <div className="city-row">
        <div className="city-col">
          <div className="city-sub">
            <h4>
              {upcoming ? 'Places to visit' : 'Places we visited'}
              {city.spots.length > 0 && (
                <span className="plan-count">
                  {city.spots.filter((s) => s.done).length} of {city.spots.length}
                </span>
              )}
            </h4>
            <button type="button" className="chip-btn chip-btn-line" onClick={() => setSpotForm('new')}>
              <Icon name="plus" size={14} /> Add a place
            </button>
          </div>
          {city.spots.length === 0 && <p className="plan-empty">No places yet. Add what you want to see, eat or do in {city.name}.</p>}
          {(() => {
            const row = (s: Spot, i: number) => {
              const k = SPOT_KINDS.find((x) => x.value === s.kind) ?? SPOT_KINDS[0]
                return (
                  <li key={s.id} className={`place c-${k.color} ${s.done ? 'is-done' : ''} ${hot === s.id ? 'is-hot' : ''}`} onPointerEnter={() => setHot(s.id)} onPointerLeave={() => setHot(null)}>
                    <span className="place-thumb">
                      <PlaceThumb spot={s} city={city} own={(s.photo_id && media.find((x) => x.id === s.photo_id)) || null} onOpen={setOpenPic} />
                      <span className="place-no">{i + 1}</span>
                    </span>
                    <div className="place-text">
                      <p className="place-name">
                        {s.name}
                        <span className="spot-kind">{k.label}</span>
                      </p>
                      {s.note && <p className="place-note">{s.note}</p>}
                      {s.lat == null && <p className="place-off">Not on the map yet</p>}
                    </div>
                    <button type="button" className="spot-check" role="checkbox" aria-checked={s.done} aria-label={`${s.name}: ${s.done ? 'visited' : 'not visited yet'}`} onClick={() => toggle(s)}>
                      {s.done && <Icon name="check" size={16} />}
                    </button>
                    <button type="button" className="icon-btn" onClick={() => setSpotForm(s)} aria-label={`Edit ${s.name}`}>
                      <Icon name="pencil" size={16} />
                    </button>
                  </li>
                )
            }
            const numbered = city.spots.map((s, i) => ({ s, i }))
            const days = [...new Set(city.spots.map((s) => s.day).filter((d): d is string => !!d))].sort()
            // No place has a day: one plain list, as before.
            if (!days.length) return <ol className="places">{numbered.map(({ s, i }) => row(s, i))}</ol>
            const anytime = numbered.filter(({ s }) => !s.day)
            return (
              <div className="dayblocks">
                {days.map((day) => {
                  const list = numbered.filter(({ s }) => s.day === day)
                  const date = parseDate(day)
                  return (
                    <section key={day} className="dayblock" aria-label={fmtShort(day)}>
                      <header className="dayblock-head">
                        <span className="daybadge" aria-hidden="true">
                          <small>{fmtShort(day).slice(0, 3)}</small>
                          <strong>{date.getDate()}</strong>
                          <small>{fmtShort(day).split(' ')[2]}</small>
                        </span>
                        <div>
                          <h5>
                            {date.toLocaleDateString('en-GB', { weekday: 'long' })}
                            <span className="dayblock-no">Day {Math.round((+date - +parseDate(moment.start_date)) / 86400000) + 1}</span>
                          </h5>
                          <p>
                            {plural(list.length, 'place')}
                            {list.some(({ s }) => s.done) ? `, ${list.filter(({ s }) => s.done).length} visited` : ''}
                          </p>
                        </div>
                      </header>
                      <ol className="places">{list.map(({ s, i }) => row(s, i))}</ol>
                    </section>
                  )
                })}
                {anytime.length > 0 && (
                  <section className="dayblock is-anytime" aria-label="Any day">
                    <header className="dayblock-head">
                      <span className="daybadge" aria-hidden="true">
                        <Icon name="star" size={22} />
                      </span>
                      <div>
                        <h5>Any day</h5>
                        <p>{plural(anytime.length, 'place')} with no particular day</p>
                      </div>
                    </header>
                    <ol className="places">{anytime.map(({ s, i }) => row(s, i))}</ol>
                  </section>
                )}
              </div>
            )
          })()}
        </div>
        <PlacesMap city={city} hot={hot} onHot={setHot} />
      </div>

      {openPic && <Lightbox items={[openPic]} index={0} onIndex={() => {}} onClose={() => setOpenPic(null)} moment={moment} />}
      {stayForm && <StayForm moment={moment} city={city} stay={stayForm === 'new' ? undefined : stayForm} onClose={() => setStayForm(null)} />}
      {cityForm && <CityForm moment={moment} city={city} onClose={() => setCityForm(false)} />}
      {rideForm && <TransportForm moment={moment} city={city} ride={rideForm === 'new' ? undefined : rideForm} onClose={() => setRideForm(null)} />}
      {spotForm && <SpotForm moment={moment} city={city} spot={spotForm === 'new' ? undefined : spotForm} onClose={() => setSpotForm(null)} />}
    </article>
  )
}

const MISS = 'spotmiss:v1:'
const missed = (id: string) => {
  try {
    return window.localStorage.getItem(MISS + id) === '1'
  } catch {
    return false
  }
}
const pause = (ms: number) => new Promise((r) => window.setTimeout(r, ms))

/**
 * Places that came without a position (typed by name, or read from a PDF) are looked up on
 * OpenStreetMap one at a time, about one a second as its usage policy asks, and their pins saved
 * to the trip. A place that can't be found is remembered in this browser so it is not asked again;
 * "Find on map" in the place's form still works for those.
 */
function useAutoLocate(moment: Moment): { left: number; total: number } {
  const { saveMoment } = useStore()
  const latest = useRef(moment)
  latest.current = moment
  const [progress, setProgress] = useState({ left: 0, total: 0 })
  const waiting = moment.cities.flatMap((c) => c.spots.filter((s) => s.lat == null && !missed(s.id)).map((s) => s.id)).join(',')

  useEffect(() => {
    if (!waiting || import.meta.env.MODE === 'singlefile') return
    let live = true
    const jobs = latest.current.cities.flatMap((c) => c.spots.filter((s) => s.lat == null && !missed(s.id)).map((s) => ({ city: c, spot: s })))
    setProgress({ left: jobs.length, total: jobs.length })
    ;(async () => {
      const found = new Map<string, [number, number]>()
      const flush = async () => {
        if (!found.size) return
        const now = latest.current
        await saveMoment({ ...now, cities: now.cities.map((c) => ({ ...c, spots: c.spots.map((s) => (found.has(s.id) && s.lat == null ? { ...s, lng: found.get(s.id)![0], lat: found.get(s.id)![1] } : s)) })) }).catch(() => {})
        found.clear()
      }
      for (let i = 0; i < jobs.length && live; i++) {
        const { city, spot } = jobs[i]
        try {
          const hit = (await searchSpots(spot.name, city))[0]
          if (hit) found.set(spot.id, [hit.lng, hit.lat])
          else window.localStorage.setItem(MISS + spot.id, '1')
        } catch {
          break // the search can't be reached (offline, or blocked): try again on a later visit
        }
        if (!live) break
        setProgress({ left: jobs.length - i - 1, total: jobs.length })
        // Save as each city is finished, so pins appear city by city.
        if (i === jobs.length - 1 || jobs[i + 1].city.id !== city.id) await flush()
        await pause(1200)
      }
      await flush()
      if (live) setProgress({ left: 0, total: 0 })
    })()
    return () => {
      live = false
    }
    // Runs once per trip page; `waiting` shrinks as pins are saved, which must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moment.id])

  return progress
}

export function CityPlanner({ moment, focusCity }: { moment: Moment; focusCity?: string }) {
  const [adding, setAdding] = useState(false)
  const locating = useAutoLocate(moment)
  const upcoming = moment.start_date > todayStr()
  return (
    <section className="plan planner">
      <div className="plan-head">
        <h2>
          <span className="plan-icon bg-jade">
            <Icon name="pin" size={20} />
          </span>
          {upcoming ? 'Trip planner' : 'City by city'}
          <span className="plan-count">{plural(moment.cities.length, 'city', 'cities')}</span>
        </h2>
        <button type="button" className="btn btn-quiet" onClick={() => setAdding(true)}>
          <Icon name="plus" size={16} /> Add a city
        </button>
      </div>
      {locating.left > 0 && (
        <p className="locating" role="status">
          Finding your places on the map: {locating.total - locating.left} of {locating.total} checked. Pins appear as each city is done.
        </p>
      )}
      <div className="city-list">
        {moment.cities.map((c, i) => (
          <CityCard key={c.id} moment={moment} city={c} index={i} focused={focusCity === c.id} />
        ))}
      </div>
      {adding && <CityForm moment={moment} onClose={() => setAdding(false)} />}
    </section>
  )
}

/* ───────── Forms ───────── */

function useSave(moment: Moment, onClose: () => void) {
  const { saveMoment, say } = useStore()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const save = async (cities: CityStop[], message: string, added?: string) => {
    setSaving(true)
    try {
      await saveMoment({ ...moment, cities: [...cities].sort((a, b) => a.arrive.localeCompare(b.arrive)) })
      // `added` is the calendar key of something new with a date: offer to put it in the calendar.
      say(message, added && (moment.end_date ?? moment.start_date) >= todayStr() ? calendarOffer(moment.id, added) : undefined)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Try again.')
      setSaving(false)
    }
  }
  return { save, error, setError, saving }
}

function CityForm({ moment, city, onClose }: { moment: Moment; city?: CityStop; onClose: () => void }) {
  const last = moment.cities[moment.cities.length - 1]
  const [name, setName] = useState(city?.name ?? '')
  const [country, setCountry] = useState(city?.country ?? moment.country)
  const [coords, setCoords] = useState<[number, number] | null>(city ? [city.lng, city.lat] : null)
  const [arrive, setArrive] = useState(city?.arrive ?? last?.leave ?? moment.start_date)
  const [leave, setLeave] = useState(city?.leave ?? moment.end_date ?? moment.start_date)
  const [note, setNote] = useState(city?.note ?? '')
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<PlaceHit[] | null>(null)
  const { save, error, setError, saving } = useSave(moment, onClose)

  const search = async () => {
    if (!query.trim()) return
    setError('')
    try {
      setHits(await searchPlaces(query.trim()))
    } catch {
      setError('City search isn’t reachable right now, so new cities can’t be placed on the map. Try again in a moment.')
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setError('Give the city a name.')
    if (!coords) return setError('Search for the city and pick a result, so it can be put on the map.')
    if (leave < arrive) return setError('The leaving date is before the arrival date.')
    const next: CityStop = { id: city?.id ?? uid(), name: name.trim(), country: country.trim(), lng: coords[0], lat: coords[1], arrive, leave, note: note.trim(), transports: city?.transports ?? [], spots: city?.spots ?? [] }
    save([...moment.cities.filter((c) => c.id !== next.id), next], city ? 'City saved' : 'City added')
  }

  return (
    <Modal title={city ? 'Edit city' : 'Add a city'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="field">
          <span>Find the city</span>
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
              placeholder="Kyoto"
            />
            <button type="button" className="btn btn-quiet" onClick={search}>
              Search
            </button>
          </div>
          {hits && (
            <ul className="hits">
              {hits.length === 0 && <li className="muted">Nothing found. Try another spelling.</li>}
              {hits.map((hit, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => {
                      setName(hit.name)
                      setCountry(countryAt(hit.lng, hit.lat) || hit.country)
                      setCoords([hit.lng, hit.lat])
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
          <p className={`pinned ${coords ? 'is-set' : ''}`}>{coords ? `On the map: ${name || 'this city'}${country ? `, ${country}` : ''}` : 'Not on the map yet'}</p>
        </div>
        <div className="row">
          <label className="field">
            <span>City name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={50} />
          </label>
          <label className="field">
            <span>Country</span>
            <input value={country} onChange={(e) => setCountry(e.target.value)} maxLength={60} />
          </label>
        </div>
        <div className="row">
          <label className="field">
            <span>Arrive</span>
            <input type="date" value={arrive} onChange={(e) => setArrive(e.target.value)} required />
          </label>
          <label className="field">
            <span>Leave</span>
            <input type="date" value={leave} min={arrive} onChange={(e) => setLeave(e.target.value)} required />
          </label>
        </div>
        <label className="field">
          <span>A few words about it</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Why you are going, or what you remember" maxLength={300} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="form-foot">
          {city && moment.cities.length > 1 && (
            <button type="button" className="btn btn-quiet btn-left" onClick={() => save(moment.cities.filter((c) => c.id !== city.id), 'City removed')} disabled={saving}>
              Remove city and its plans
            </button>
          )}
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={saving}>
            {city ? 'Save city' : 'Add city'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}

interface Origin {
  key: string
  name: string
  lat: number | null
  lng: number | null
}

function TransportForm({ moment, city, ride, onClose }: { moment: Moment; city: CityStop; ride?: Transport; onClose: () => void }) {
  // Where a journey into this city could start: the trip's other cities and the airports you land at.
  const origins = useMemo<Origin[]>(() => {
    const list: Origin[] = moment.cities.filter((c) => c.id !== city.id).map((c) => ({ key: `city:${c.id}`, name: c.name, lat: c.lat, lng: c.lng }))
    for (const f of moment.flights) {
      if (f.to_lat == null || f.to_lng == null) continue
      if (haversineKm([f.to_lng, f.to_lat], [city.lng, city.lat]) > 1500) continue // the flight home lands somewhere else
      const name = `${f.to_city || f.to} airport`
      if (!list.some((o) => o.name === name)) list.push({ key: `air:${f.to}`, name, lat: f.to_lat, lng: f.to_lng })
    }
    if (ride && !list.some((o) => o.name === ride.from_name)) list.unshift({ key: 'kept', name: ride.from_name, lat: ride.from_lat, lng: ride.from_lng })
    return list
  }, [moment, city.id, city.lat, city.lng, ride])

  const idx = moment.cities.findIndex((c) => c.id === city.id)
  const previous = idx > 0 ? `city:${moment.cities[idx - 1].id}` : origins[0]?.key ?? 'else'
  const [mode, setMode] = useState<Mode>(ride?.mode ?? 'train')
  const [originKey, setOriginKey] = useState(ride ? origins.find((o) => o.name === ride.from_name)?.key ?? 'else' : previous)
  const [custom, setCustom] = useState<Origin | null>(null)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<PlaceHit[] | null>(null)
  const [depart, setDepart] = useState(ride?.depart ?? `${city.arrive}T09:00`)
  const [arrive, setArrive] = useState(ride?.arrive ?? '')
  const [operator, setOperator] = useState(ride?.operator ?? '')
  const [number, setNumber] = useState(ride?.number ?? '')
  const [seat, setSeat] = useState(ride?.seat ?? '')
  const [confirmation, setConfirmation] = useState(ride?.confirmation ?? '')
  const [note, setNote] = useState(ride?.note ?? '')
  const [booked, setIsBooked] = useState(ride ? rideBooked(ride) : true)
  const { save, error, setError, saving } = useSave(moment, onClose)

  const withRides = (rides: Transport[]) => moment.cities.map((c) => (c.id === city.id ? { ...c, transports: rides.sort((a, b) => a.depart.localeCompare(b.depart)) } : c))

  const search = async () => {
    if (!query.trim()) return
    setError('')
    try {
      setHits(await searchPlaces(query.trim()))
    } catch {
      setError('Place search isn’t reachable right now. You can still type the name; it just won’t be drawn on the map.')
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const origin = originKey === 'else' ? custom ?? { key: 'else', name: query.trim(), lat: null, lng: null } : origins.find((o) => o.key === originKey)
    if (!origin || !origin.name) return setError('Say where this journey starts.')
    if (arrive && depart && arrive < depart) return setError('The arrival is before the departure.')
    const next: Transport = {
      id: ride?.id ?? uid(), mode, from_name: origin.name, from_lat: origin.lat, from_lng: origin.lng,
      depart, arrive, operator: operator.trim(), number: number.trim(), seat: seat.trim(), confirmation: confirmation.trim().toUpperCase(), note: note.trim(), booked,
    }
    save(withRides([...city.transports.filter((t) => t.id !== next.id), next]), ride ? 'Journey saved' : 'Journey added', ride ? undefined : `r:${next.id}`)
  }

  return (
    <Modal title={ride ? `Edit the journey to ${city.name}` : `Add a journey to ${city.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="row">
          <label className="field">
            <span>How</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
              {MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>From</span>
            <select value={originKey} onChange={(e) => setOriginKey(e.target.value)}>
              {origins.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.name}
                </option>
              ))}
              <option value="else">Somewhere else</option>
            </select>
          </label>
        </div>
        {originKey === 'else' && (
          <div className="field">
            <span>Where from</span>
            <div className="row">
              <input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setCustom(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    search()
                  }
                }}
                placeholder="Town, station or airport"
              />
              <button type="button" className="btn btn-quiet" onClick={search}>
                Find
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
                        setCustom({ key: 'else', name: hit.name, lat: hit.lat, lng: hit.lng })
                        setQuery(hit.name)
                        setHits(null)
                      }}
                    >
                      <strong>{hit.name}</strong>
                      <span>{[hit.region, hit.country].filter(Boolean).join(', ')}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className={`pinned ${custom ? 'is-set' : ''}`}>{custom ? `On the map: ${custom.name}` : 'Use Find to draw this journey on the mini map'}</p>
          </div>
        )}
        <div className="row">
          <label className="field">
            <span>Departs (optional)</span>
            <input type="datetime-local" value={depart} onChange={(e) => setDepart(e.target.value)} />
          </label>
          <label className="field">
            <span>Arrives (optional)</span>
            <input type="datetime-local" value={arrive} onChange={(e) => setArrive(e.target.value)} />
          </label>
        </div>
        <div className="row">
          <label className="field">
            <span>Company</span>
            <input value={operator} onChange={(e) => setOperator(e.target.value)} placeholder="Rail or bus company" maxLength={40} />
          </label>
          <label className="field">
            <span>Train, line or service</span>
            <input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="Name or number" maxLength={40} />
          </label>
        </div>
        <div className="row">
          <label className="field">
            <span>Seats</span>
            <input value={seat} onChange={(e) => setSeat(e.target.value)} placeholder="Car 7, 12A and 12B" maxLength={30} />
          </label>
          <label className="field">
            <span>Booking reference</span>
            <input value={confirmation} onChange={(e) => setConfirmation(e.target.value)} maxLength={20} />
          </label>
        </div>
        <BookedField value={booked} onChange={setIsBooked} what="journey" />
        <label className="field">
          <span>Note</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Platform, where to change, what to bring" maxLength={160} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="form-foot">
          {ride && (
            <button type="button" className="btn btn-quiet btn-left" onClick={() => save(withRides(city.transports.filter((t) => t.id !== ride.id)), 'Journey removed')} disabled={saving}>
              Remove journey
            </button>
          )}
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={saving}>
            {ride ? 'Save journey' : 'Add journey'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}

function SpotForm({ moment, city, spot, onClose }: { moment: Moment; city: CityStop; spot?: Spot; onClose: () => void }) {
  const [name, setName] = useState(spot?.name ?? '')
  const [kind, setKind] = useState<SpotKind>(spot?.kind ?? 'sight')
  const [note, setNote] = useState(spot?.note ?? '')
  const [done, setDone] = useState(spot?.done ?? city.arrive <= todayStr())
  const [day, setDay] = useState(spot?.day ?? '')
  const [book, setBook] = useState<'' | 'needed' | 'booked'>(spot?.book ?? '')
  const cityDays = useMemo(() => {
    const out: string[] = []
    for (let d = city.arrive; d && d <= (city.leave || city.arrive) && out.length < 40; d = addDays(d, 1)) out.push(d)
    return out
  }, [city.arrive, city.leave])
  const [coords, setCoords] = useState<[number, number] | null>(spot?.lat != null && spot.lng != null ? [spot.lng, spot.lat] : null)
  const [hits, setHits] = useState<SpotHit[] | null>(null)
  const [finding, setFinding] = useState(false)
  const { media, upload } = useStore()
  const [photoId, setPhotoId] = useState<string | null>(spot?.photo_id ?? null)
  const [webPic, setWebPic] = useState(spot?.web_pic ?? true)
  const [uploading, setUploading] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const { save, error, setError, saving } = useSave(moment, onClose)

  // Photos to choose from: the ones taken while you were in this city first, then the rest of the trip.
  const choices = useMemo(() => {
    const here = mediaForCity(moment, city, media).filter((x) => x.kind === 'photo')
    const rest = media.filter((x) => x.moment_id === moment.id && x.kind === 'photo' && !here.includes(x))
    return [...here, ...rest].slice(0, 24)
  }, [moment, city, media])

  const addPhoto = async (file: File | undefined) => {
    if (!file) return
    setUploading(true)
    setError('')
    const { added, errors } = await upload([file], { moment_id: moment.id })
    setUploading(false)
    if (added[0]) setPhotoId(added[0].id)
    else setError(errors[0] ?? 'That photo could not be added.')
    if (picker.current) picker.current.value = ''
  }

  const withSpots = (spots: Spot[]) => moment.cities.map((c) => (c.id === city.id ? { ...c, spots } : c))

  const find = async () => {
    if (!name.trim()) return setError('Type the name of the place first.')
    setError('')
    setFinding(true)
    try {
      setHits(await searchSpots(name.trim(), city))
    } catch {
      setError('Map search isn’t reachable right now. You can add the place anyway; it just won’t get a pin.')
    } finally {
      setFinding(false)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setError('Give the place a name.')
    const next: Spot = { id: spot?.id ?? uid(), name: name.trim(), kind, done, day: day || null, note: note.trim(), lng: coords?.[0] ?? null, lat: coords?.[1] ?? null, photo_id: photoId, web_pic: webPic, ...(book ? { book } : {}) }
    save(withSpots(spot ? city.spots.map((s) => (s.id === next.id ? next : s)) : [...city.spots, next]), spot ? 'Place saved' : 'Place added', spot || !next.day ? undefined : `p:${next.id}`)
  }

  return (
    <Modal title={spot ? 'Edit place' : `Add a place in ${city.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="field">
          <span>Place</span>
          <div className="row">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !coords) {
                  e.preventDefault()
                  find()
                }
              }}
              placeholder="A sight, a restaurant, a walk"
              maxLength={60}
            />
            <button type="button" className="btn btn-quiet" onClick={find} disabled={finding}>
              {finding ? 'Looking' : 'Find on map'}
            </button>
          </div>
          {hits && (
            <ul className="hits">
              {hits.length === 0 && <li className="muted">Not found near {city.name}. Try a shorter name, or add it without a pin.</li>}
              {hits.map((hit, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => {
                      setCoords([hit.lng, hit.lat])
                      setHits(null)
                    }}
                  >
                    <strong>{hit.name}</strong>
                    <span>{hit.detail}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className={`pinned ${coords ? 'is-set' : ''}`}>
            {coords ? 'Pinned on the mini map.' : 'No pin yet. “Find on map” looks it up near ' + city.name + '.'}{' '}
            {coords && (
              <button type="button" className="link-btn" onClick={() => setCoords(null)}>
                Remove the pin
              </button>
            )}
          </p>
        </div>
        <label className="field">
          <span>What kind of place</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as SpotKind)}>
            {SPOT_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Does it need booking?</span>
          <select value={book} onChange={(e) => setBook(e.target.value as '' | 'needed' | 'booked')}>
            <option value="">Nothing to book</option>
            <option value="needed">Yes, still to book</option>
            <option value="booked">Yes, and it is booked</option>
          </select>
        </label>
        <label className="field">
          <span>Day</span>
          <select value={day} onChange={(e) => setDay(e.target.value)}>
            <option value="">Any day</option>
            {cityDays.map((d) => (
              <option key={d} value={d}>
                {fmtShort(d)}
              </option>
            ))}
            {day && !cityDays.includes(day) && <option value={day}>{fmtShort(day)}</option>}
          </select>
        </label>
        <label className="field">
          <span>Description</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Why it is on the list, or what it was like" maxLength={240} />
        </label>
        <div className="field">
          <span>Picture</span>
          <div className="pic-grid" role="group" aria-label="Choose a picture for this place">
            {choices.map((x) => (
              <button key={x.id} type="button" className="pic-choice" aria-pressed={photoId === x.id} onClick={() => setPhotoId(photoId === x.id ? null : x.id)} aria-label={x.caption || 'Trip photo'}>
                <img src={x.thumb_url || x.url} alt="" loading="lazy" />
              </button>
            ))}
            <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => addPhoto(e.target.files?.[0])} />
            <button type="button" className="pic-choice pic-add" onClick={() => picker.current?.click()} disabled={uploading}>
              <Icon name="plus" size={18} />
              <span>{uploading ? 'Adding' : 'New photo'}</span>
            </button>
          </div>
          <p className="field-help field-help-flat">
            {photoId ? 'Your photo is shown beside the place. Press it again to unpick it.' : choices.length ? 'Pick one of your photos from this trip, or add a new one.' : 'Add a photo of the place, or leave it to Wikipedia.'}
          </p>
        </div>
        <label className="check">
          <input type="checkbox" checked={webPic} onChange={(e) => setWebPic(e.target.checked)} /> With no photo of our own, show one from Wikipedia
        </label>
        <label className="check">
          <input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} /> We have been here
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="form-foot">
          {spot && (
            <button type="button" className="btn btn-quiet btn-left" onClick={() => save(withSpots(city.spots.filter((s) => s.id !== spot.id)), 'Place removed')} disabled={saving}>
              Remove place
            </button>
          )}
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={saving}>
            {spot ? 'Save place' : 'Add place'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
