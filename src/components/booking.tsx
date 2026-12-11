import { useMemo } from 'react'
import { useStore } from '../lib/store'
import { bookingLinks, type BookGroup, type BookPlan } from '../lib/bookingLinks'
import { fmtRange, fmtShort } from '../lib/util'
import { Icon } from './ui'
import { Logo } from './logo'
import { siteDomain } from '../lib/brands'

const SECTIONS: { kind: BookGroup['kind']; title: string; icon: string; color: string }[] = [
  { kind: 'flight', title: 'Flights', icon: 'plane', color: 'azure' },
  { kind: 'stay', title: 'Places to stay', icon: 'bed', color: 'violet' },
  { kind: 'ride', title: 'Between cities', icon: 'train', color: 'tangerine' },
  { kind: 'do', title: 'Tours, tickets and tables', icon: 'star', color: 'jade' },
]

const nice = (detail: string) => {
  const [a, b] = detail.split(' to ')
  if (/^\d{4}-\d{2}-\d{2}$/.test(a ?? '')) return b ? fmtRange(a, b) : fmtShort(a) + detail.slice(10)
  return detail
}

/**
 * Every booking link for a trip in one panel: flights, a stay in each city, the way between
 * cities, and things to do, each opening the booking site with this trip's places and dates.
 */
export function BookingLinks({ plan, open }: { plan: BookPlan; open: boolean }) {
  const { settings } = useStore()
  const groups = useMemo(() => bookingLinks(plan, settings), [plan, settings])
  if (!groups.length) return null

  return (
    <details className="booking" open={open}>
      <summary>
        <span>
          <strong>Booking links</strong>
          <small>Flights, stays, trains and things to do for this plan, with the dates filled in</small>
        </span>
        <Icon name="right" size={18} />
      </summary>
      <div className="booking-grid">
        {SECTIONS.map((sec) => {
          const list = groups.filter((g) => g.kind === sec.kind)
          if (!list.length) return null
          return (
            <section key={sec.kind} className={`booking-col c-${sec.color}`}>
              <h3>
                <span className="tip-icon" aria-hidden="true">
                  <Icon name={sec.icon} size={18} />
                </span>
                {sec.title}
              </h3>
              {list.map((g, i) => (
                <div key={i} className="booking-item">
                  <p>
                    <strong>{g.title}</strong>
                    {g.detail && <span>{nice(g.detail)}</span>}
                  </p>
                  <ul>
                    {g.links.map((l) => (
                      <li key={l.site}>
                        <a href={l.url} target="_blank" rel="noreferrer">
                          <Logo domain={l.domain ?? siteDomain(l.url)} name={l.site} size={18} />
                          {l.site}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {sec.kind === 'flight' && !plan.flights.length && !settings.home_place.trim() && <p className="booking-hint">Set your home city in Settings and flight searches from home appear here.</p>}
            </section>
          )
        })}
      </div>
      <p className="booking-note">These open each site’s own search in a new tab. Nothing is booked or shared from here.</p>
    </details>
  )
}
