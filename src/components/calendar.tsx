import { useEffect, useMemo, useState } from 'react'
import { googleLink, openIcs, REMINDERS, toIcs, tripEvents, type CalEvent } from '../lib/calendar'
import { useStore } from '../lib/store'
import { plural } from '../lib/util'
import { Icon, Modal } from './ui'
import { Logo } from './logo'

/* Any part of the site can ask for the calendar sheet; one host in the app shows it. */
interface Ask {
  momentId: string
  /** The event just added, to offer first. */
  focus?: string
}
const EVENT = 'traveldate:add-to-calendar'
export function openCalendar(momentId: string, focus?: string) {
  window.dispatchEvent(new CustomEvent<Ask>(EVENT, { detail: { momentId, focus } }))
}
/** What a "just added" message offers: a button that opens the calendar sheet at that item. */
export const calendarOffer = (momentId: string, focus?: string) => ({ label: 'Add to calendar', run: () => openCalendar(momentId, focus) })

const KIND_COLOR: Record<CalEvent['kind'], string> = { trip: 'sun', flight: 'azure', stay: 'violet', ride: 'jade', place: 'pink' }

function Targets({ tripId, tripTitle, events, one }: { tripId: string; tripTitle: string; events: CalEvent[]; one?: boolean }) {
  const { say } = useStore()
  const file = async () => {
    const ok = await openIcs(one ? events[0].title : tripTitle, toIcs(events, tripId))
    if (!ok) say('The calendar file could not be saved from this view. Open the site in a browser and try again.')
  }
  return (
    <span className="cal-targets">
      <button type="button" className="cal-target" onClick={file}>
        <Logo domain="apple.com" name="Apple Calendar" size={18} />
        {one ? 'Apple' : 'Apple Calendar or Outlook'}
      </button>
      {one && (
        <a className="cal-target" href={googleLink(events[0])} target="_blank" rel="noreferrer">
          <Logo domain="calendar.google.com" name="Google Calendar" size={18} />
          Google
        </a>
      )}
    </span>
  )
}

function Row({ tripId, event, fresh }: { tripId: string; event: CalEvent; fresh?: boolean }) {
  return (
    <li className={`cal-row c-${KIND_COLOR[event.kind]} ${fresh ? 'is-fresh' : ''}`}>
      <span className="cal-row-icon" aria-hidden="true">
        <Icon name={event.icon} size={15} />
      </span>
      <span className="cal-row-text">
        <strong>{event.title}</strong>
        <small>{event.when}</small>
      </span>
      <Targets tripId={tripId} tripTitle={event.title} events={[event]} one />
    </li>
  )
}

/** The sheet: the item just added (if any), the whole trip as one file, then every event on its own. */
function CalendarSheet({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const { moments, settings } = useStore()
  const moment = moments.find((m) => m.id === ask.momentId)
  const events = useMemo(() => (moment ? tripEvents(moment, settings) : []), [moment, settings])
  if (!moment) return null
  const fresh = events.find((e) => e.key === ask.focus)
  const parts = (['flight', 'stay', 'ride', 'place'] as const).map((k) => [k, events.filter((e) => e.kind === k).length] as const).filter(([, n]) => n)
  const words = { flight: ['flight', 'flights'], stay: ['stay', 'stays'], ride: ['journey', 'journeys'], place: ['planned place', 'planned places'] } as const
  return (
    <Modal title="Add to calendar" onClose={onClose} wide>
      <div className="cal">
        {fresh && (
          <section>
            <h3>Just added</h3>
            <ul className="cal-list">
              <Row tripId={moment.id} event={fresh} fresh />
            </ul>
          </section>
        )}
        <section className="cal-all">
          <h3>The whole trip</h3>
          <p>
            “{moment.title}” as {plural(events.length, 'event')}: the trip dates{parts.length ? ', ' : ''}
            {parts.map(([k, n]) => plural(n, words[k][0], words[k][1])).join(', ')}. Adding it again later updates what is already there.
          </p>
          <Targets tripId={moment.id} tripTitle={moment.title} events={events} />
          <a className="cal-target" href={googleLink(events[0])} target="_blank" rel="noreferrer">
            <Logo domain="calendar.google.com" name="Google Calendar" size={18} />
            Google Calendar: trip dates only
          </a>
          <p className="cal-note">{REMINDERS}</p>
          <p className="cal-note">For everything in Google Calendar at once, download the file and use Import in Google Calendar’s settings on a computer.</p>
        </section>
        {events.length > 1 && (
          <section>
            <h3>One at a time</h3>
            <ul className="cal-list">
              {events
                .filter((e) => e.kind !== 'trip' && e.key !== fresh?.key)
                .map((e) => (
                  <Row key={e.key} tripId={moment.id} event={e} />
                ))}
            </ul>
          </section>
        )}
      </div>
    </Modal>
  )
}

/** Mounted once in the app: shows the sheet whenever something asks for it. */
export function CalendarHost() {
  const [ask, setAsk] = useState<Ask | null>(null)
  useEffect(() => {
    const on = (e: Event) => setAsk((e as CustomEvent<Ask>).detail)
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])
  return ask ? <CalendarSheet ask={ask} onClose={() => setAsk(null)} /> : null
}
