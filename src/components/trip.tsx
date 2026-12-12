import { calendarOffer } from './calendar'
import { flightKey } from '../lib/calendar'
import { BookedField } from './bookcheck'
import { flightBooked, stayBooked } from '../lib/bookings'
import { Logo } from './logo'
import { BOOKED_WITH, airlineBrand, brandIn } from '../lib/brands'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { CityStop, Flight, Media, Moment, Stay, Who } from '../lib/types'
import { findPlacePic, type PlacePic } from '../lib/placePics'
import { findGooglePhoto } from '../lib/googlePlaces'
import { cityOfStay } from '../lib/cities'
import { useStore } from '../lib/store'
import { findAirport } from '../lib/geo'
import { searchAirports, type AirportHit } from '../lib/airportSearch'
import { journeyCaption, outboundLegs, whoLabel } from '../lib/journeys'
import { readTicket, type TicketFlight } from '../lib/ticket'
import { flightKm } from '../lib/stats'
import { daysBetween, fmtShort, plural, timeOf, todayStr, uid } from '../lib/util'
import { Icon, Modal, Segmented } from './ui'
import { WorldMap } from './WorldMap'

/** Whole days from today until a date (negative once it has passed). */
export const daysUntil = (date: string) => daysBetween(todayStr(), date)

export function countdownLabel(m: Moment): string {
  const d = daysUntil(m.start_date)
  if (d > 1) return `In ${d} days`
  if (d === 1) return 'Tomorrow'
  if (d === 0) return 'Today'
  const end = m.end_date ?? m.start_date
  if (daysUntil(end) >= 0) return 'Happening now'
  return ''
}

/* ───────── Flights ───────── */

/** "Booked with": pick a site from the list or type any other name. Its logo then shows beside the booking. */
function BookedWithField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const brand = brandIn(value)
  return (
    <label className="field">
      <span>Booked with (optional)</span>
      <span className="viafield">
        {brand && <Logo domain={brand.domain} name={brand.name} size={20} />}
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="Trip.com, Airbnb, the airline" maxLength={40} list="booked-with" />
      </span>
      <datalist id="booked-with">
        {BOOKED_WITH.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
    </label>
  )
}

/**
 * A flight as a boarding pass, kept short. The same flight taken by both of you is one pass with
 * both names on it, not two. The pass shows what you look for at a glance: who, the airline and
 * number, the two airports with their times, the date, the booking reference and who it was
 * booked with. Seats, e-ticket numbers and the distance sit behind "Details", where each
 * traveller's own record can be edited.
 */
export function BoardingPass({ flights, onEdit }: { flights: Flight[]; onEdit?: (flight: Flight) => void }) {
  const { settings } = useStore()
  const [open, setOpen] = useState(false)
  const flight = flights[0]
  const km = Math.round(flightKm(flight))
  const air = airlineBrand(flight.number, flight.airline)
  const vias = [...new Set(flights.map((f) => f.booked_via).filter(Boolean))] as string[]
  const via = vias[0] ? brandIn(vias[0]) : null
  const refs = [...new Set(flights.map((f) => f.confirmation).filter(Boolean))]
  const who = flights.length > 1 ? [...new Set([...flights].sort((x, y) => x.who.localeCompare(y.who)).map((f) => whoLabel(f.who, settings)))].join(' & ') : whoLabel(flight.who, settings)
  const nextDay = flight.arrive.slice(0, 10) > flight.depart.slice(0, 10) && flight.depart.length >= 10
  const more = flights.length > 1 || flights.some((f) => f.seat || f.ticket)
  return (
    <article className={`pass ${flights.length > 1 ? 'who-both' : `who-${flight.who}`} ${open ? 'is-open' : ''}`}>
      <div className="pass-main">
        <p className="pass-top">
          <span className="pass-who">{who}</span>
          <span className="pass-airline">
            {air && <Logo domain={air.domain} name={air.name} size={18} />}
            {flight.airline || 'Flight'} <span className="pass-no">{flight.number}</span>
          </span>
        </p>
        <div className="pass-route">
          <div>
            <strong>{flight.from || '???'}</strong>
            <span>
              <b>{timeOf(flight.depart) || 'No time'}</b>
              <i>{flight.from_city}</i>
            </span>
          </div>
          <div className="pass-line">
            <Icon name="plane" size={18} />
            <span className="pass-date">{fmtShort(flight.depart) || 'No date'}</span>
          </div>
          <div className="pass-to">
            <strong>{flight.to || '???'}</strong>
            <span>
              <i>{flight.to_city}</i>
              <b>
                {timeOf(flight.arrive) || 'No time'}
                {nextDay && <sup title="Arrives the next day">+1</sup>}
              </b>
            </span>
          </div>
        </div>
      </div>
      <div className="pass-stub">
        <dl>
          <div>
            <dt>Booking</dt>
            <dd>{refs.length === 0 ? 'Not set' : refs.length === 1 ? refs[0] : `${refs.length} references`}</dd>
          </div>
          {vias[0] && (
            <div>
              <dt className="sr-only">Booked with</dt>
              <dd className="pass-via">
                {via && <Logo domain={via.domain} name={via.name} size={16} />}
                {vias[0]}
              </dd>
            </div>
          )}
        </dl>
        <div className="pass-acts">
          {more && (
            <button type="button" className="chip-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? 'Less' : 'Details'}
            </button>
          )}
          {onEdit && flights.length === 1 && (
            <button type="button" className="chip-btn pass-edit" onClick={() => onEdit(flight)} aria-label={`Edit flight ${flight.number}`} title="Edit">
              <Icon name="pencil" size={14} />
            </button>
          )}
        </div>
      </div>
      {open && (
        <ul className="pass-more">
          {flights.map((f) => (
            <li key={f.id}>
              <strong>{whoLabel(f.who, settings)}</strong>
              <span>Seat {f.seat || 'not set'}</span>
              {f.ticket && <span>E-ticket {f.ticket}</span>}
              {refs.length > 1 && f.confirmation && <span>Booking {f.confirmation}</span>}
              {onEdit && flights.length > 1 && (
                <button type="button" className="chip-btn pass-edit" onClick={() => onEdit(f)} aria-label={`Edit ${whoLabel(f.who, settings)}'s flight ${f.number}`} title="Edit">
                  <Icon name="pencil" size={14} />
                </button>
              )}
            </li>
          ))}
          {km > 0 && <li className="pass-more-note">{km.toLocaleString()} km in the air</li>}
        </ul>
      )}
    </article>
  )
}

/**
 * One end of a flight: a search box that finds airports by city, airport name or code, and the
 * three-letter code it resolves to. The code can still be typed directly.
 */
function AirportField({ label, code, city, example, onCode, onCity }: { label: string; code: string; city: string; example: [string, string]; onCode: (v: string) => void; onCity: (v: string) => void }) {
  const [hits, setHits] = useState<AirportHit[]>([])
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    let live = true
    searchAirports(city).then((list) => live && setHits(list))
    return () => {
      live = false
    }
  }, [city, open])

  useEffect(() => {
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    window.addEventListener('pointerdown', away)
    return () => window.removeEventListener('pointerdown', away)
  }, [])

  const pick = (h: AirportHit) => {
    onCode(h.code)
    onCity(h.city || h.name)
    setOpen(false)
  }

  return (
    <div className="row airpick-row">
      <div className="field airpick" ref={box}>
        <span>{label}: search a city or airport</span>
        <input
          value={city}
          onChange={(e) => {
            onCity(e.target.value)
            setOpen(true)
          }}
          onFocus={() => city.trim().length >= 2 && !code && setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && open && hits[0]) {
              e.preventDefault()
              pick(hits[0])
            }
            if (e.key === 'Escape') setOpen(false)
          }}
          placeholder={example[1]}
          maxLength={40}
          aria-label={`${label}: search a city or airport`}
          role="combobox"
          aria-expanded={open && hits.length > 0}
          autoComplete="off"
        />
        {open && city.trim().length >= 2 && (
          <ul className="hits airpick-list">
            {hits.length === 0 && <li className="muted">No airport found for that. Try the city’s name, or type the code on the right.</li>}
            {hits.map((h) => (
              <li key={h.code}>
                <button type="button" onClick={() => pick(h)}>
                  <strong>
                    <span className="airpick-code">{h.code}</span> {h.name}
                  </strong>
                  <span>{h.city ? `${h.city}, ${h.km} km from the centre` : h.large ? 'Major airport' : 'Regional airport'}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <label className="field field-narrow">
        <span>Code</span>
        <input className="code-input" value={code} onChange={(e) => onCode(e.target.value.toUpperCase())} placeholder={example[0]} maxLength={3} aria-label={`${label}: airport code`} />
      </label>
    </div>
  )
}

function useAirport(code: string) {
  const [state, setState] = useState<{ code: string; name: string; lat: number | null; lng: number | null } | null>(null)
  useEffect(() => {
    const c = code.trim().toUpperCase()
    if (c.length !== 3) return setState(null)
    let live = true
    findAirport(c)
      .then((a) => live && setState(a ? { code: c, name: a.name, lat: a.lat, lng: a.lng } : { code: c, name: '', lat: null, lng: null }))
      .catch(() => live && setState({ code: c, name: '', lat: null, lng: null }))
    return () => {
      live = false
    }
  }, [code])
  return state
}

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (c) => c.toUpperCase())
const fmtFound = (t: TicketFlight, names?: { a: string; b: string }) =>
  [
    t.number,
    t.from && t.to ? `${t.from} to ${t.to}` : t.from || t.to,
    t.depart ? `${fmtShort(t.depart)} ${timeOf(t.depart)}` : '',
    t.passenger ? `for ${names && (t.who === 'a' || t.who === 'b') ? `${names[t.who]} (${titleCase(t.passenger)})` : titleCase(t.passenger)}` : '',
  ]
    .filter(Boolean)
    .join(', ')

export function FlightForm({ moment, flight, onClose, startWithTicket }: { moment: Moment; flight?: Flight; onClose: () => void; startWithTicket?: boolean }) {
  const { saveMoment, say, settings } = useStore()
  const upcomingTrip = (moment.end_date ?? moment.start_date) >= todayStr()
  const [who, setWho] = useState<Who>(flight?.who ?? 'both')
  const [airline, setAirline] = useState(flight?.airline ?? '')
  const [number, setNumber] = useState(flight?.number ?? '')
  const [from, setFrom] = useState(flight?.from ?? '')
  const [fromCity, setFromCity] = useState(flight?.from_city ?? '')
  const [to, setTo] = useState(flight?.to ?? '')
  const [toCity, setToCity] = useState(flight?.to_city ?? '')
  const [depart, setDepart] = useState(flight?.depart ?? `${moment.start_date}T09:00`)
  const [arrive, setArrive] = useState(flight?.arrive ?? '')
  const [seat, setSeat] = useState(flight?.seat ?? '')
  const [confirmation, setConfirmation] = useState(flight?.confirmation ?? '')
  const [ticket, setTicket] = useState(flight?.ticket ?? '')
  const [bookedVia, setBookedVia] = useState(flight?.booked_via ?? '')
  const [booked, setIsBooked] = useState(flight ? flightBooked(flight) : true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [reading, setReading] = useState(false)
  const [found, setFound] = useState<TicketFlight[] | null>(null)
  const [ticketNote, setTicketNote] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const a = useAirport(from)
  const b = useAirport(to)

  // Fill in the city from the airport list unless the person has typed their own.
  useEffect(() => {
    if (a?.name && !fromCity) setFromCity(a.name)
  }, [a?.code, a?.name]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (b?.name && !toCity) setToCity(b.name)
  }, [b?.code, b?.name]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Puts one flight read from a ticket into the form, ready to check. */
  const use = (t: TicketFlight) => {
    setAirline(t.airline)
    setNumber(t.number)
    setFrom(t.from)
    setFromCity('')
    setTo(t.to)
    setToCity('')
    if (t.depart) setDepart(t.depart)
    setArrive(t.arrive)
    setSeat(t.seat)
    setConfirmation(t.confirmation)
    setTicket(t.ticket ?? '')
    if (t.bookedVia) setBookedVia(t.bookedVia)
    if (t.who) setWho(t.who)
    const missing = [!t.number && 'flight number', (!t.from || !t.to) && 'airports', !t.depart && 'date', !t.arrive && 'arrival time'].filter(Boolean)
    if (t.guessed && t.from && t.to) return setTicketNote(`Filled in from the ticket. It printed no airport codes, so ${t.from} and ${t.to} were picked from the city names. Check them.`)
    setTicketNote(missing.length ? `Filled in from the ticket. Not found: ${missing.join(', ')}. Check the rest too.` : 'Filled in from the ticket. Check it against the ticket before saving.')
  }

  const readFile = async (file: File | undefined) => {
    if (!file) return
    setError('')
    setTicketNote('')
    setFound(null)
    setReading(true)
    try {
      const flights = await readTicket(file, { a: settings.name_a, b: settings.name_b }, moment.start_date)
      if (flights.length === 1) use(flights[0])
      else setFound(flights)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That PDF could not be read.')
    } finally {
      setReading(false)
      if (picker.current) picker.current.value = ''
    }
  }

  const save = async (list: Flight[], message: string, added?: Flight) => {
    setSaving(true)
    try {
      await saveMoment({ ...moment, flights: list.sort((x, y) => x.depart.localeCompare(y.depart)) })
      // Something new with a date still ahead: offer to put it in the calendar.
      say(message, upcomingTrip && /added/.test(message) ? calendarOffer(moment.id, added?.depart ? flightKey(added) : undefined) : undefined)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Try again.')
      setSaving(false)
    }
  }

  /** Saves every flight found on the ticket in one go, looking up each airport. */
  const addAll = async () => {
    if (!found) return
    const usable = found.filter((t) => t.from.length === 3 && t.to.length === 3)
    const made: Flight[] = []
    for (const t of usable) {
      const [x, y] = await Promise.all([findAirport(t.from), findAirport(t.to)])
      made.push({
        id: uid(), who: t.who ?? who, airline: t.airline, number: t.number,
        from: t.from, from_city: x?.name ?? '', from_lat: x?.lat ?? null, from_lng: x?.lng ?? null,
        to: t.to, to_city: y?.name ?? '', to_lat: y?.lat ?? null, to_lng: y?.lng ?? null,
        depart: t.depart || `${moment.start_date}T09:00`, arrive: t.arrive, seat: t.seat, confirmation: t.confirmation, ...(t.ticket ? { ticket: t.ticket } : {}), ...(t.bookedVia ? { booked_via: t.bookedVia } : {}),
      })
    }
    if (!made.length) return setError('None of those flights had both airports, so pick one and fill in the rest.')
    save([...moment.flights, ...made], `${plural(made.length, 'flight')} added. Check them against the ticket.`)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (from.trim().length !== 3 || to.trim().length !== 3) return setError('Pick both airports from the search, or type their three-letter codes.')
    if (arrive && depart && arrive < depart) return setError('The arrival is before the departure. Both are local times, so add the date the flight lands.')
    const f: Flight = {
      id: flight?.id ?? uid(),
      who,
      airline: airline.trim(),
      number: number.trim().toUpperCase(),
      from: from.trim().toUpperCase(),
      from_city: fromCity.trim(),
      from_lat: a?.lat ?? flight?.from_lat ?? null,
      from_lng: a?.lng ?? flight?.from_lng ?? null,
      to: to.trim().toUpperCase(),
      to_city: toCity.trim(),
      to_lat: b?.lat ?? flight?.to_lat ?? null,
      to_lng: b?.lng ?? flight?.to_lng ?? null,
      depart,
      arrive,
      seat: seat.trim(),
      confirmation: confirmation.trim().toUpperCase(),
      ...(ticket.trim() ? { ticket: ticket.trim() } : {}),
      ...(bookedVia.trim() ? { booked_via: bookedVia.trim() } : {}),
      booked,
    }
    save([...moment.flights.filter((x) => x.id !== f.id), f], flight ? 'Flight saved' : 'Flight added', f)
  }

  const hint = (state: ReturnType<typeof useAirport>, code: string) =>
    code.trim().length !== 3 ? 'Type a city or airport name and pick from the list' : !state ? 'Looking it up' : state.name ? `${state.code}: ${state.name}` : 'Not in the airport list, so its distance won’t be counted'

  return (
    <Modal title={flight ? 'Edit flight' : 'Add a flight'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {!flight && (
          <div className={`ticket ${startWithTicket ? 'is-lead' : ''}`}>
            <input ref={picker} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => readFile(e.target.files?.[0])} />
            <button type="button" className="btn btn-quiet" onClick={() => picker.current?.click()} disabled={reading}>
              <Icon name="ticket" size={16} /> {reading ? 'Reading the ticket' : 'Fill in from a ticket PDF'}
            </button>
            <p className="ticket-help">Reads the flight number, airports, date, times and booking reference from an e-ticket or itinerary. The PDF stays on this device.</p>
            {ticketNote && <p className="ticket-note" role="status">{ticketNote}</p>}
            {found && (
              <div className="ticket-found" role="status">
                <p>
                  {found.some((t) => t.passenger)
                    ? `${plural(new Set(found.map((t) => t.number + t.depart)).size, 'flight')} for ${plural(new Set(found.map((t) => t.passenger)).size, 'passenger')} on this ticket, so each of you gets your own copy.`
                    : `${plural(found.length, 'flight')} found on this ticket.`}{' '}
                  Pick one to check and edit, or add them all.
                  {found.some((t) => t.whoGuessed) ? ' The passenger names don’t match the names in Settings, so check who is who.' : ''}
                </p>
                <ul>
                  {found.map((t, i) => (
                    <li key={i}>
                      <button
                        type="button"
                        onClick={() => {
                          use(t)
                          setFound(null)
                        }}
                      >
                        {fmtFound(t, { a: settings.name_a, b: settings.name_b }) || 'Flight with missing details'}
                      </button>
                    </li>
                  ))}
                </ul>
                <button type="button" className="btn" onClick={addAll} disabled={saving}>
                  Add all {found.length} flights
                </button>
              </div>
            )}
          </div>
        )}

        <div className="field">
          <span>Who is flying</span>
          <Segmented<Who>
            label="Who is flying"
            value={who}
            onChange={setWho}
            options={[{ value: 'a', label: settings.name_a }, { value: 'b', label: settings.name_b }, { value: 'both', label: 'Both of us' }]}
          />
        </div>
        <div className="row">
          <label className="field">
            <span>Airline</span>
            <input value={airline} onChange={(e) => setAirline(e.target.value)} placeholder="Airline name" maxLength={40} />
          </label>
          <label className="field field-narrow">
            <span>Flight number</span>
            <input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="AB 123" maxLength={10} />
          </label>
        </div>
        <AirportField label="From" code={from} city={fromCity} example={['LHR', 'London']} onCode={setFrom} onCity={setFromCity} />
        <p className={`field-help ${a?.name ? 'is-ok' : ''}`}>{hint(a, from)}</p>
        <AirportField label="To" code={to} city={toCity} example={['HND', 'Tokyo']} onCode={setTo} onCity={setToCity} />
        <p className={`field-help ${b?.name ? 'is-ok' : ''}`}>{hint(b, to)}</p>
        <div className="row">
          <label className="field">
            <span>Departs (local time)</span>
            <input type="datetime-local" value={depart} onChange={(e) => setDepart(e.target.value)} required />
          </label>
          <label className="field">
            <span>Arrives (local time)</span>
            <input type="datetime-local" value={arrive} onChange={(e) => setArrive(e.target.value)} />
          </label>
        </div>
        <div className="row">
          <label className="field">
            <span>Seats</span>
            <input value={seat} onChange={(e) => setSeat(e.target.value)} placeholder="23A, 23B" maxLength={20} />
          </label>
          <label className="field">
            <span>Booking reference</span>
            <input value={confirmation} onChange={(e) => setConfirmation(e.target.value)} placeholder="K7XQ2M" maxLength={12} />
          </label>
        </div>
        <div className="row">
          <label className="field">
            <span>E-ticket number (optional)</span>
            <input value={ticket} onChange={(e) => setTicket(e.target.value)} placeholder="000-1234567890" maxLength={20} />
          </label>
          <BookedWithField value={bookedVia} onChange={setBookedVia} />
        </div>
        <BookedField value={booked} onChange={setIsBooked} what="flight" />

        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="form-foot">
          {flight && (
            <button type="button" className="btn btn-quiet btn-left" onClick={() => save(moment.flights.filter((x) => x.id !== flight.id), 'Flight removed')} disabled={saving}>
              Remove flight
            </button>
          )}
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={saving}>
            {flight ? 'Save flight' : 'Add flight'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}

/* ───────── The journey: who flew from where ───────── */

/** Runs 0 to 1 over `fly` ms, rests, then starts again. `nonce` restarts it. Still at 1 with reduced motion. */
export function useLoop(fly: number, rest: number, nonce: number) {
  const [progress, setProgress] = useState(0)
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return setProgress(1)
    let raf = 0
    let start = performance.now() + 500
    const tick = (now: number) => {
      const t = now - start
      if (t > fly + rest) start = now + 400
      setProgress(Math.max(0, Math.min(1, t / fly)))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [fly, rest, nonce])
  return progress
}

export function JourneyCard({ moment }: { moment: Moment }) {
  const { settings, moments } = useStore()
  const legs = useMemo(() => outboundLegs(moment), [moment])
  const [nonce, setNonce] = useState(0)
  const progress = useLoop(3600, 2600, nonce)
  const focus = useMemo(() => legs.flatMap((l) => [l.from, l.to]), [legs])
  const upcoming = daysUntil(moment.start_date) > 0
  if (!legs.length) return null
  const people: Who[] = (['a', 'b', 'both'] as Who[]).filter((w) => legs.some((l) => l.who === w))
  return (
    <section className="journey" aria-label="How we got there">
      <div className="journey-map">
        <WorldMap moments={moments} selectedId={null} onSelect={() => {}} compact focus={focus} journey={{ legs, progress }} names={{ a: settings.name_a, b: settings.name_b }} />
      </div>
      <div className="journey-text">
        <h2>{upcoming ? 'How we get there' : 'How we got there'}</h2>
        <p className="journey-caption">{journeyCaption(moment, legs, settings, upcoming)}</p>
        <ul className="journey-legend">
          {people.map((w) => (
            <li key={w} className={`who-${w}`}>
              <span className="journey-swatch" aria-hidden="true" /> {whoLabel(w, settings)}
            </li>
          ))}
        </ul>
        <button type="button" className="chip-btn" onClick={() => setNonce((n) => n + 1)}>
          <Icon name="replay" size={14} /> Replay
        </button>
      </div>
    </section>
  )
}

/* ───────── Stays ───────── */

export const nightsOf = (s: Stay) => (s.check_in && s.check_out ? Math.max(0, daysBetween(s.check_in, s.check_out)) : 0)

/**
 * The picture beside a stay: your own photo if you picked one, otherwise a picture found by the
 * hotel's name (well-known hotels have one; a street address or a private rental will not),
 * otherwise the bed icon.
 */
function StayPic({ stay, own, onOpen }: { stay: Stay; own: Media | null; onOpen?: (m: Media) => void }) {
  const [web, setWeb] = useState<PlacePic | null>(null)
  const [broken, setBroken] = useState(false)
  const isAddress = /^\d/.test(stay.name.trim())

  useEffect(() => {
    setWeb(null)
    setBroken(false)
    if (own || isAddress) return
    let live = true
    // Google Places first when a key is set (it knows almost every hotel), then the free sources.
    findGooglePhoto(stay.name, stay.city)
      .catch(() => null)
      .then((pic) => pic ?? findPlacePic(stay.name, stay.city))
      .then((pic) => live && setWeb(pic))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [own, isAddress, stay.name, stay.city])

  if (own) {
    return (
      <button type="button" className="stay-pic" onClick={() => onOpen?.(own)} aria-label={`Open your photo of ${stay.name}`}>
        <img src={own.thumb_url || own.url} alt="" loading="lazy" />
      </button>
    )
  }
  if (web && !broken) {
    return (
      <a className="stay-pic is-web" href={web.page} target="_blank" rel="noreferrer" title={`Photo from ${web.source}: ${web.title}${web.credit ? `, by ${web.credit}` : ''}. Open its page for the author and licence.`}>
        <img src={web.url} alt={`${stay.name}, from ${web.source}`} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" onError={() => setBroken(true)} />
        <span className="place-pic-src">{web.source === 'Wikimedia Commons' ? 'Commons' : web.source === 'Google Maps' ? `Google${web.credit ? ` · ${web.credit}` : ''}` : web.source}</span>
      </a>
    )
  }
  return (
    <span className="stay-icon" aria-hidden="true">
      <Icon name="bed" size={22} />
    </span>
  )
}

export function StayCard({ stay, onEdit, own = null, onOpen }: { stay: Stay; onEdit?: () => void; own?: Media | null; onOpen?: (m: Media) => void }) {
  const nights = nightsOf(stay)
  const via = stay.booked_via ? brandIn(stay.booked_via) : null
  const named = brandIn(`${stay.name} ${stay.note}`)
  return (
    <article className="stay">
      <StayPic stay={stay} own={own} onOpen={onOpen} />
      <div className="stay-text">
        <h5 className="stay-name">
          {!stay.booked_via && named && <Logo domain={named.domain} name={named.name} size={20} />}
          {stay.name}
        </h5>
        <p>{stay.city}</p>
        <p className="stay-dates">
          {fmtShort(stay.check_in)} to {fmtShort(stay.check_out)}
        </p>
        {stay.note && <p className="stay-note">{stay.note}</p>}
        {stay.booked_via && (
          <p className="stay-via">
            {via && <Logo domain={via.domain} name={via.name} size={18} />}
            Booked with {stay.booked_via}
          </p>
        )}
      </div>
      <div className="stay-side">
        {nights > 0 && <span className="stay-nights">{plural(nights, 'night')}</span>}
        {stay.confirmation && <span className="stay-ref">Ref {stay.confirmation}</span>}
        {onEdit && (
          <button type="button" className="chip-btn" onClick={onEdit}>
            <Icon name="pencil" size={14} /> Edit
          </button>
        )}
      </div>
    </article>
  )
}

export function StayForm({ moment, stay, city: forCity, onClose }: { moment: Moment; stay?: Stay; city?: CityStop; onClose: () => void }) {
  const { saveMoment, say, media, upload } = useStore()
  const home = stay ? cityOfStay(moment, stay) : forCity ?? moment.cities[0]
  const [photoId, setPhotoId] = useState<string | null>(stay?.photo_id ?? null)
  const [uploading, setUploading] = useState(false)
  const photoPicker = useRef<HTMLInputElement>(null)
  const choices = useMemo(() => media.filter((x) => x.moment_id === moment.id && x.kind === 'photo').slice(0, 24), [media, moment.id])
  const [name, setName] = useState(stay?.name ?? '')
  const [cityId, setCityId] = useState(home.id)
  const [checkIn, setCheckIn] = useState(stay?.check_in ?? home.arrive)
  const [checkOut, setCheckOut] = useState(stay?.check_out ?? (home.leave !== home.arrive ? home.leave : ''))
  const [confirmation, setConfirmation] = useState(stay?.confirmation ?? '')
  const [note, setNote] = useState(stay?.note ?? '')
  const [bookedVia, setBookedVia] = useState(stay?.booked_via ?? '')
  const [booked, setIsBooked] = useState(stay ? stayBooked(stay) : true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const save = async (list: Stay[], message: string, added?: Stay) => {
    setSaving(true)
    try {
      await saveMoment({ ...moment, stays: list.sort((x, y) => x.check_in.localeCompare(y.check_in)) })
      say(message, added && (moment.end_date ?? moment.start_date) >= todayStr() && /added/.test(message) ? calendarOffer(moment.id, `s:${added.id}`) : undefined)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Try again.')
      setSaving(false)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setError('Add the name of the place you stayed.')
    if (checkOut && checkOut < checkIn) return setError('Check-out is before check-in.')
    const s: Stay = { id: stay?.id ?? uid(), name: name.trim(), city: moment.cities.find((c) => c.id === cityId)?.name ?? home.name, check_in: checkIn, check_out: checkOut || checkIn, confirmation: confirmation.trim().toUpperCase(), note: note.trim(), photo_id: photoId, ...(bookedVia.trim() ? { booked_via: bookedVia.trim() } : {}), booked }
    save([...moment.stays.filter((x) => x.id !== s.id), s], stay ? 'Stay saved' : 'Stay added', s)
  }

  return (
    <Modal title={stay ? 'Edit stay' : 'Add a stay'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Hotel or place</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Park Hotel" maxLength={60} />
        </label>
        {moment.cities.length > 1 && (
          <label className="field">
            <span>City</span>
            <select
              value={cityId}
              onChange={(e) => {
                // Moving a stay to another city brings its dates along, unless they were set by hand for an existing stay.
                const next = moment.cities.find((c) => c.id === e.target.value)
                setCityId(e.target.value)
                if (next && !stay) {
                  setCheckIn(next.arrive)
                  setCheckOut(next.leave !== next.arrive ? next.leave : '')
                }
              }}
            >
              {moment.cities.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="row">
          <label className="field">
            <span>Check-in</span>
            <input type="date" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} required />
          </label>
          <label className="field">
            <span>Check-out</span>
            <input type="date" value={checkOut} min={checkIn} onChange={(e) => setCheckOut(e.target.value)} />
          </label>
        </div>
        <div className="row">
          <label className="field">
            <span>Booking reference</span>
            <input value={confirmation} onChange={(e) => setConfirmation(e.target.value)} maxLength={20} />
          </label>
          <label className="field">
            <span>Note</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Room with the balcony" maxLength={300} />
          </label>
        </div>
        <BookedWithField value={bookedVia} onChange={setBookedVia} />
        <BookedField value={booked} onChange={setIsBooked} what="stay" />
        <div className="field">
          <span>Picture</span>
          <div className="pic-grid" role="group" aria-label="Choose a picture for this stay">
            {choices.map((x) => (
              <button key={x.id} type="button" className="pic-choice" aria-pressed={photoId === x.id} onClick={() => setPhotoId(photoId === x.id ? null : x.id)} aria-label={x.caption || 'Trip photo'}>
                <img src={x.thumb_url || x.url} alt="" loading="lazy" />
              </button>
            ))}
            <input
              ref={photoPicker}
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file) return
                setUploading(true)
                setError('')
                const { added, errors } = await upload([file], { moment_id: moment.id })
                setUploading(false)
                if (added[0]) setPhotoId(added[0].id)
                else setError(errors[0] ?? 'That photo could not be added.')
                if (photoPicker.current) photoPicker.current.value = ''
              }}
            />
            <button type="button" className="pic-choice pic-add" onClick={() => photoPicker.current?.click()} disabled={uploading}>
              <Icon name="plus" size={18} />
              <span>{uploading ? 'Adding' : 'New photo'}</span>
            </button>
          </div>
          <p className="field-help field-help-flat">
            {photoId ? 'Your photo is shown beside the stay. Press it again to unpick it.' : 'Pick or add your own photo of the place. Without one, a well-known hotel gets a picture found by its name; a rental or an address has none to find.'}
          </p>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="form-foot">
          {stay && (
            <button type="button" className="btn btn-quiet btn-left" onClick={() => save(moment.stays.filter((x) => x.id !== stay.id), 'Stay removed')} disabled={saving}>
              Remove stay
            </button>
          )}
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={saving}>
            {stay ? 'Save stay' : 'Add stay'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
