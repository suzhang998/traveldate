import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { CityStop, Flight, Moment, Stay, Who } from '../lib/types'
import { cityOfStay } from '../lib/cities'
import { useStore } from '../lib/store'
import { findAirport } from '../lib/geo'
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

export function BoardingPass({ flight, onEdit }: { flight: Flight; onEdit?: () => void }) {
  const { settings } = useStore()
  const km = Math.round(flightKm(flight))
  return (
    <article className={`pass who-${flight.who}`}>
      <div className="pass-main">
        <p className="pass-top">
          <span className="pass-who">{whoLabel(flight.who, settings)}</span>
          <span>
            {flight.airline || 'Flight'} <span className="pass-no">{flight.number}</span>
          </span>
        </p>
        <div className="pass-route">
          <div>
            <strong>{flight.from || '???'}</strong>
            <span>{flight.from_city}</span>
          </div>
          <div className="pass-line" aria-hidden="true">
            <Icon name="plane" size={22} />
          </div>
          <div className="pass-to">
            <strong>{flight.to || '???'}</strong>
            <span>{flight.to_city}</span>
          </div>
        </div>
        <dl className="pass-facts">
          <div>
            <dt>Date</dt>
            <dd>{fmtShort(flight.depart) || 'Not set'}</dd>
          </div>
          <div>
            <dt>Departs</dt>
            <dd>{timeOf(flight.depart) || 'Not set'}</dd>
          </div>
          <div>
            <dt>Arrives</dt>
            <dd>{timeOf(flight.arrive) || 'Not set'}</dd>
          </div>
          {km > 0 && (
            <div>
              <dt>Distance</dt>
              <dd>{km.toLocaleString()} km</dd>
            </div>
          )}
        </dl>
      </div>
      <div className="pass-stub">
        <dl>
          <div>
            <dt>Seats</dt>
            <dd>{flight.seat || 'Not set'}</dd>
          </div>
          <div>
            <dt>Booking</dt>
            <dd>{flight.confirmation || 'Not set'}</dd>
          </div>
        </dl>
        {onEdit && (
          <button type="button" className="chip-btn" onClick={onEdit}>
            <Icon name="pencil" size={14} /> Edit
          </button>
        )}
      </div>
    </article>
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

const fmtFound = (t: TicketFlight) =>
  [t.number, t.from && t.to ? `${t.from} to ${t.to}` : t.from || t.to, t.depart ? `${fmtShort(t.depart)} ${timeOf(t.depart)}` : ''].filter(Boolean).join(', ')

export function FlightForm({ moment, flight, onClose, startWithTicket }: { moment: Moment; flight?: Flight; onClose: () => void; startWithTicket?: boolean }) {
  const { saveMoment, say, settings } = useStore()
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
    if (t.who) setWho(t.who)
    const missing = [!t.number && 'flight number', (!t.from || !t.to) && 'airports', !t.depart && 'date', !t.arrive && 'arrival time'].filter(Boolean)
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

  const save = async (list: Flight[], message: string) => {
    setSaving(true)
    try {
      await saveMoment({ ...moment, flights: list.sort((x, y) => x.depart.localeCompare(y.depart)) })
      say(message)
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
        depart: t.depart || `${moment.start_date}T09:00`, arrive: t.arrive, seat: t.seat, confirmation: t.confirmation,
      })
    }
    if (!made.length) return setError('None of those flights had both airports, so pick one and fill in the rest.')
    save([...moment.flights, ...made], `${plural(made.length, 'flight')} added. Check them against the ticket.`)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (from.trim().length !== 3 || to.trim().length !== 3) return setError('Use the three-letter airport codes, like LHR and HND.')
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
    }
    save([...moment.flights.filter((x) => x.id !== f.id), f], flight ? 'Flight saved' : 'Flight added')
  }

  const hint = (state: ReturnType<typeof useAirport>, code: string) =>
    code.trim().length !== 3 ? 'Three letters' : !state ? 'Looking it up' : state.name ? state.name : 'Not in the airport list, so its distance won’t be counted'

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
                <p>{plural(found.length, 'flight')} found on this ticket. Pick one to check and edit, or add them all.</p>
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
                        {fmtFound(t) || 'Flight with missing details'}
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
        <div className="row">
          <label className="field field-narrow">
            <span>From</span>
            <input className="code-input" value={from} onChange={(e) => setFrom(e.target.value.toUpperCase())} placeholder="LHR" maxLength={3} />
          </label>
          <label className="field">
            <span>City or airport</span>
            <input value={fromCity} onChange={(e) => setFromCity(e.target.value)} placeholder="London" maxLength={40} />
          </label>
        </div>
        <p className={`field-help ${a?.name ? 'is-ok' : ''}`}>{hint(a, from)}</p>
        <div className="row">
          <label className="field field-narrow">
            <span>To</span>
            <input className="code-input" value={to} onChange={(e) => setTo(e.target.value.toUpperCase())} placeholder="HND" maxLength={3} />
          </label>
          <label className="field">
            <span>City or airport</span>
            <input value={toCity} onChange={(e) => setToCity(e.target.value)} placeholder="Tokyo" maxLength={40} />
          </label>
        </div>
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

export function StayCard({ stay, onEdit }: { stay: Stay; onEdit?: () => void }) {
  const nights = nightsOf(stay)
  return (
    <article className="stay">
      <span className="stay-icon" aria-hidden="true">
        <Icon name="bed" size={22} />
      </span>
      <div className="stay-text">
        <h5 className="stay-name">{stay.name}</h5>
        <p>{stay.city}</p>
        <p className="stay-dates">
          {fmtShort(stay.check_in)} to {fmtShort(stay.check_out)}
        </p>
        {stay.note && <p className="stay-note">{stay.note}</p>}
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
  const { saveMoment, say } = useStore()
  const home = stay ? cityOfStay(moment, stay) : forCity ?? moment.cities[0]
  const [name, setName] = useState(stay?.name ?? '')
  const [cityId, setCityId] = useState(home.id)
  const [checkIn, setCheckIn] = useState(stay?.check_in ?? home.arrive)
  const [checkOut, setCheckOut] = useState(stay?.check_out ?? (home.leave !== home.arrive ? home.leave : ''))
  const [confirmation, setConfirmation] = useState(stay?.confirmation ?? '')
  const [note, setNote] = useState(stay?.note ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const save = async (list: Stay[], message: string) => {
    setSaving(true)
    try {
      await saveMoment({ ...moment, stays: list.sort((x, y) => x.check_in.localeCompare(y.check_in)) })
      say(message)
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
    const s: Stay = { id: stay?.id ?? uid(), name: name.trim(), city: moment.cities.find((c) => c.id === cityId)?.name ?? home.name, check_in: checkIn, check_out: checkOut || checkIn, confirmation: confirmation.trim().toUpperCase(), note: note.trim() }
    save([...moment.stays.filter((x) => x.id !== s.id), s], stay ? 'Stay saved' : 'Stay added')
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
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Room with the balcony" maxLength={120} />
          </label>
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
