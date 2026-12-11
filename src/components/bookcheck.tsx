import { useMemo, useState } from 'react'
import { bookingsOf, setBooked, toBook, type BookItem } from '../lib/bookings'
import { useStore } from '../lib/store'
import type { Moment } from '../lib/types'
import { plural } from '../lib/util'
import { Icon, Link } from './ui'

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
 * On a trip's page: "Is everything booked?". Every flight, stay, ride and place that needs a
 * booking, each with a yes or not-yet, plus what has not been added at all.
 */
export function BookingCheck({ moment }: { moment: Moment }) {
  const { settings } = useStore()
  const items = useMemo(() => bookingsOf(moment, settings), [moment, settings])
  const { toggle, busy } = useToggle()
  if (!items.length) return null
  const open = items.filter((i) => !i.booked)
  const real = items.filter((i) => !i.missing)
  return (
    <details className={`bookcheck ${open.length ? '' : 'is-done'}`} open={open.length > 0}>
      <summary>
        <span className="bookcheck-icon" aria-hidden="true">
          <Icon name={open.length ? 'ticket' : 'check'} size={20} />
        </span>
        <span className="bookcheck-title">
          <strong>Is everything booked?</strong>
          <small>{open.length ? `${plural(open.length, 'thing')} still to book or add. Tick each one off as you book it.` : 'Yes. Every flight, stay and ride on this trip is booked.'}</small>
        </span>
        {real.length > 0 && (
          <span className="bookcheck-count">
            {real.filter((i) => i.booked).length} of {real.length} booked
          </span>
        )}
      </summary>
      <ul className="bookcheck-list">
        {items.map((i) => (
          <li key={i.key} className={`bookrow c-${KIND_COLOR[i.kind]} ${i.booked ? 'is-booked' : ''} ${i.missing ? 'is-missing' : ''}`}>
            <span className="bookrow-icon" aria-hidden="true">
              <Icon name={i.icon} size={16} />
            </span>
            <span className="bookrow-text">
              <strong>{i.label}</strong>
              <small>{i.detail}</small>
            </span>
            {i.missing ? (
              <span className="bookrow-hint">Add it below</span>
            ) : (
              <div className="segmented bookrow-toggle" role="group" aria-label={`${i.label}: booked?`}>
                <button type="button" aria-pressed={i.booked} onClick={() => !i.booked && toggle(i, true)} disabled={busy === i.key}>
                  Booked
                </button>
                <button type="button" aria-pressed={!i.booked} onClick={() => i.booked && toggle(i, false)} disabled={busy === i.key}>
                  Not yet
                </button>
              </div>
            )}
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
                {i.missing ? (
                  <Link to={`moments/${i.trip.id}${i.cityId ? `/${i.cityId}` : ''}`} className="chip-btn chip-btn-line">
                    Add
                  </Link>
                ) : (
                  <button type="button" className="bookrow-tick" onClick={() => toggle(i, true)} disabled={busy === i.key} aria-label={`Mark as booked: ${i.label}`} title="Mark as booked">
                    <Icon name="check" size={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
