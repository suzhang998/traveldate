import { useEffect, useMemo, useState } from 'react'
import { loadAirports, type Airport } from '../lib/geo'
import { bookingsOf, setBooked, toBook, type BookItem } from '../lib/bookings'
import { useStore } from '../lib/store'
import type { Moment } from '../lib/types'
import { plural, todayStr } from '../lib/util'
import { Icon, Link } from './ui'
import { Logo } from './logo'
import { brandColor, siteDomain } from '../lib/brands'
import type { CSSProperties, ReactNode } from 'react'

const KIND_COLOR: Record<BookItem['kind'], string> = { flight: 'azure', stay: 'violet', ride: 'jade', place: 'pink' }

/** "Booked? Yes / Not yet", asked in the forms for a flight, a stay and a ride. */
export function BookedField({ value, onChange, what }: { value: boolean; onChange: (v: boolean) => void; what: string }) {
  return (
    <div className="field bookedfield">
      <span>Is this {what} booked?</span>
      <div className="segmented" role="group" aria-label={`Is this ${what} booked?`}>
        <button type="button" aria-pressed={value} onClick={() => onChange(true)}>
          Yes, booked
        </button>
        <button type="button" aria-pressed={!value} onClick={() => onChange(false)}>
          Not yet
        </button>
      </div>
    </div>
  )
}

/** The sites where one unbooked thing can be booked, each with its own logo, opening with the place and dates filled in. */
export function BookSites({ item }: { item: BookItem }) {
  if (!item.sites?.length) return null
  return (
    <p className="booksites">
      <span>{item.kind === 'flight' && item.missing ? 'Search on' : 'Book it on'}</span>
      {item.sites.map((l) => {
        const domain = l.domain ?? siteDomain(l.url)
        const tint = brandColor(domain)
        return (
          <a key={l.site} href={l.url} target="_blank" rel="noreferrer" className={tint ? 'has-brand' : ''} style={tint ? ({ '--brand': tint.bg } as CSSProperties) : undefined}>
            <Logo domain={domain} name={l.site} size={20} />
            {l.site}
          </a>
        )
      })}
      {item.note && <small className="booksites-note">{item.note}</small>}
    </p>
  )
}

/** How many things on a trip are still to book, for a tag on its card. 0 for a trip that is over. */
export function useToBookCount(moment: Moment): number {
  const { settings } = useStore()
  return useMemo(() => ((moment.end_date ?? moment.start_date) >= todayStr() ? bookingsOf(moment, settings).filter((i) => !i.booked && i.date >= todayStr()).length : 0), [moment, settings])
}

/** The built-in airport list, once it has loaded: flight searches then open with both airports filled in. */
function useAirports(): Map<string, Airport> | null {
  const [airports, setAirports] = useState<Map<string, Airport> | null>(null)
  useEffect(() => {
    let on = true
    loadAirports().then((a) => on && setAirports(a), () => {})
    return () => void (on = false)
  }, [])
  return airports
}

function useToggle() {
  const { moments, saveMoment, say } = useStore()
  const [busy, setBusy] = useState('')
  const toggle = async (item: BookItem, booked: boolean) => {
    const trip = moments.find((m) => m.id === item.trip.id)
    if (!trip || item.missing) return
    setBusy(item.key)
    try {
      await saveMoment(setBooked(trip, item, booked))
      say(booked ? 'Marked as booked' : 'Marked as not booked yet')
    } catch {
      say('Could not save that. Try again.')
    } finally {
      setBusy('')
    }
  }
  return { toggle, busy }
}

/** What is still to book on a trip that is not over yet. Booked things are left out. */
export function useToBookItems(moment: Moment): BookItem[] {
  const { settings } = useStore()
  const airports = useAirports()
  return useMemo(() => ((moment.end_date ?? moment.start_date) < todayStr() ? [] : bookingsOf(moment, settings, airports).filter((i) => !i.booked)), [moment, settings, airports])
}

/**
 * A short list of things to book, one line each: what it is, a Book button that opens the sites
 * to book it on, and either a tick (it exists, mark it booked) or Add (it is not on the trip yet).
 * Only one item's sites are open at a time, so the list stays short. Nothing is drawn when the
 * list is empty.
 */
function ToBookStrip({ title, items, onAdd }: { title: string; items: BookItem[]; onAdd?: (item: BookItem) => void }) {
  const { toggle, busy } = useToggle()
  const [open, setOpen] = useState('')
  if (!items.length) return null
  return (
    <section className="tbstrip" aria-label={title}>
      <h4 className="tbstrip-head">
        {title}
        <span>{items.length}</span>
      </h4>
      <ul>
        {items.map((i) => (
          <li key={i.key} className={`tbrow c-${KIND_COLOR[i.kind]}`}>
            <span className="tbrow-icon" aria-hidden="true">
              <Icon name={i.icon} size={15} />
            </span>
            <span className="tbrow-text">
              <strong>{i.label}</strong>
              <small>{i.detail}</small>
            </span>
            <span className="tbrow-acts">
              {i.sites && i.sites.length > 0 && (
                <button type="button" className="chip-btn chip-btn-solid" aria-expanded={open === i.key} onClick={() => setOpen(open === i.key ? '' : i.key)}>
                  Book
                </button>
              )}
              {i.missing ? (
                onAdd && (
                  <button type="button" className="chip-btn chip-btn-line" onClick={() => onAdd(i)} aria-label={`Add it to the trip: ${i.label}`}>
                    Add
                  </button>
                )
              ) : (
                <button type="button" className="bookrow-tick" onClick={() => toggle(i, true)} disabled={busy === i.key} aria-label={`Mark as booked: ${i.label}`} title="Mark as booked">
                  <Icon name="check" size={15} />
                </button>
              )}
            </span>
            {open === i.key && <BookSites item={i} />}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** At the top of a trip's page, in the Flights section: the flights from home and back that are not booked or not added yet. */
export function FlightsToBook({ moment, onAdd, empty }: { moment: Moment; onAdd: () => void; empty?: ReactNode }) {
  const items = useToBookItems(moment).filter((i) => i.kind === 'flight')
  // `empty` is what the Flights section says when it has nothing to show at all.
  if (!items.length) return <>{empty}</>
  return <ToBookStrip title="Flights to book" items={items} onAdd={onAdd} />
}

/** Inside a city's card: the stay, the ride in and the places of that city that are not booked or not added yet. */
export function CityToBook({ moment, cityId, cityName, onAdd }: { moment: Moment; cityId: string; cityName: string; onAdd: (kind: BookItem['kind']) => void }) {
  const items = useToBookItems(moment).filter((i) => i.kind !== 'flight' && i.cityId === cityId)
  return <ToBookStrip title={`To book in ${cityName}`} items={items} onAdd={(i) => onAdd(i.kind)} />
}

/** Whatever is left: things to book that belong to no city on the trip (a stay in a place that is not one of its cities). */
export function BookingCheck({ moment }: { moment: Moment }) {
  const cities = new Set(moment.cities.map((c) => c.id))
  const items = useToBookItems(moment).filter((i) => i.kind !== 'flight' && !(i.cityId && cities.has(i.cityId)))
  return <ToBookStrip title="Also to book" items={items} />
}

/** On the dashboard: everything not booked yet across the trips ahead, soonest first, in a list that scrolls. */
export function ToBookCard() {
  const { moments, settings } = useStore()
  const airports = useAirports()
  const items = useMemo(() => toBook(moments, settings, undefined, airports), [moments, settings, airports])
  const { toggle, busy } = useToggle()
  const trips = new Set(items.map((i) => i.trip.id)).size
  const [open, setOpen] = useState('')
  return (
    <section className="w w-tobook t-white" aria-labelledby="tobook-title">
      <header className="tobook-head">
        <h2 id="tobook-title" className="w-title">Still to book</h2>
        {items.length > 0 && <span className="tobook-count">{items.length}</span>}
      </header>
      {items.length === 0 ? (
        <p className="tobook-done">
          <Icon name="check" size={20} /> Everything on your upcoming trips is booked.
        </p>
      ) : (
        <>
          <p className="w-note">
            {plural(items.length, 'thing')} across {plural(trips, 'trip')}, soonest first. Tick one off when it’s booked.
          </p>
          <ul className="tobook-list" tabIndex={0} aria-label="Things still to book">
            {items.map((i) => (
              <li key={i.key} className={`bookrow c-${KIND_COLOR[i.kind]} ${i.missing ? 'is-missing' : ''}`}>
                <span className="bookrow-icon" aria-hidden="true">
                  <Icon name={i.icon} size={16} />
                </span>
                <Link to={`moments/${i.trip.id}${i.cityId ? `/${i.cityId}` : ''}`} className="bookrow-text">
                  <strong>{i.label}</strong>
                  <small>
                    {i.detail}, {i.trip.title}
                  </small>
                </Link>
                <span className="bookrow-acts">
                  {i.sites && i.sites.length > 0 && (
                    <button type="button" className="chip-btn chip-btn-solid" aria-expanded={open === i.key} onClick={() => setOpen(open === i.key ? '' : i.key)}>
                      Book
                    </button>
                  )}
                  {i.missing ? (
                    <Link to={`moments/${i.trip.id}${i.cityId ? `/${i.cityId}` : ''}`} className="chip-btn chip-btn-line">
                      Add
                    </Link>
                  ) : (
                    <button type="button" className="bookrow-tick" onClick={() => toggle(i, true)} disabled={busy === i.key} aria-label={`Mark as booked: ${i.label}`} title="Mark as booked">
                      <Icon name="check" size={16} />
                    </button>
                  )}
                </span>
                {open === i.key && <BookSites item={i} />}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
