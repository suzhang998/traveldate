import { useMemo, useState } from 'react'
import { bookingsOf, setBooked, toBook, type BookItem } from '../lib/bookings'
import { useStore } from '../lib/store'
import type { Moment } from '../lib/types'
import { plural, todayStr } from '../lib/util'
import { Icon, Link } from './ui'
import { Logo } from './logo'
import { brandColor, siteDomain } from '../lib/brands'
import type { CSSProperties } from 'react'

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
      <span>Book it on</span>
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
    </p>
  )
}

/** How many things on a trip are still to book, for a tag on its card. 0 for a trip that is over. */
export function useToBookCount(moment: Moment): number {
  const { settings } = useStore()
  return useMemo(() => ((moment.end_date ?? moment.start_date) >= todayStr() ? bookingsOf(moment, settings).filter((i) => !i.booked && i.date >= todayStr()).length : 0), [moment, settings])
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

/**
 * On a trip's page: what is still to book. Only the flights, stays, rides and places that are
 * not booked yet, plus what has not been added at all, each with the sites to book it on. A
 * booked item is not listed, and when nothing is left (or the trip is over) the whole card goes.
 * A tick marks an item booked; the item's own form can set it back to "not yet".
 */
export function BookingCheck({ moment }: { moment: Moment }) {
  const { settings } = useStore()
  const open = useMemo(() => bookingsOf(moment, settings).filter((i) => !i.booked), [moment, settings])
  const { toggle, busy } = useToggle()
  if (!open.length || (moment.end_date ?? moment.start_date) < todayStr()) return null
  return (
    <details className="bookcheck" open>
      <summary>
        <span className="bookcheck-icon" aria-hidden="true">
          <Icon name="ticket" size={20} />
        </span>
        <span className="bookcheck-title">
          <strong>Still to book</strong>
          <small>Book each one on any of the sites under it, then tick it off. Booked things are not listed.</small>
        </span>
        <span className="bookcheck-count">{open.length} to book</span>
      </summary>
      <ul className="bookcheck-list">
        {open.map((i) => (
          <li key={i.key} className={`bookrow c-${KIND_COLOR[i.kind]} ${i.missing ? 'is-missing' : ''}`}>
            <span className="bookrow-icon" aria-hidden="true">
              <Icon name={i.icon} size={16} />
            </span>
            <span className="bookrow-text">
              <strong>{i.label}</strong>
              <small>{i.detail}</small>
            </span>
            {i.missing ? (
              <span className="bookrow-hint">Then add it below</span>
            ) : (
              <button type="button" className="chip-btn chip-btn-line bookrow-done" onClick={() => toggle(i, true)} disabled={busy === i.key}>
                <Icon name="check" size={14} /> Mark as booked
              </button>
            )}
            <BookSites item={i} />
          </li>
        ))}
      </ul>
    </details>
  )
}

/** On the dashboard: everything not booked yet across the trips ahead, soonest first, in a list that scrolls. */
export function ToBookCard() {
  const { moments, settings } = useStore()
  const items = useMemo(() => toBook(moments, settings), [moments, settings])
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
