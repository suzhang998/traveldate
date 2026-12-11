import type { Flight, Moment, Settings, Spot, Stay, Transport } from './types'
import { cityOfStay, modeOf } from './cities'
import { whoLabel } from './journeys'
import { fmtShort, timeOf, todayStr } from './util'

/**
 * What on a trip needs booking, and whether it is.
 *
 * Every flight, stay and ride carries an answer to "is this booked?". When nobody has answered
 * yet, a sensible guess is made: a booking reference or e-ticket number means yes; a train, bus,
 * ferry or flight without one means not yet; a metro ride or a drive needs no booking. A place
 * only counts when someone marked it as needing a booking (a dinner, a timed ticket).
 * The trip also has gaps: a city with no stay, a leg with no ride. Those are listed too, since
 * they are things still to book.
 */

/** Rides you normally have to book ahead. A metro, a drive or a walk is not one. */
const BOOKABLE = new Set(['train', 'bus', 'ferry', 'flight'])
const has = (ref: string | undefined) => !!ref?.trim()

export const flightBooked = (f: Flight) => f.booked ?? (has(f.confirmation) || has(f.ticket))
export const stayBooked = (s: Stay) => s.booked ?? has(s.confirmation)
export const rideBooked = (t: Transport) => t.booked ?? (BOOKABLE.has(t.mode) ? has(t.confirmation) : true)

export interface BookItem {
  key: string
  trip: { id: string; title: string }
  /** The city to open for it, when it belongs to one. */
  cityId?: string
  kind: 'flight' | 'stay' | 'ride' | 'place'
  icon: string
  label: string
  detail: string
  /** The day it is for, YYYY-MM-DD, to put the list in order. */
  date: string
  booked: boolean
  /** Nothing has been added for this yet (no stay in a city, no ride for a leg). It can be added, not ticked. */
  missing?: boolean
  ids: string[]
}

/** Everything bookable on a trip, in date order, with the gaps. */
export function bookingsOf(m: Moment, settings: Settings): BookItem[] {
  const trip = { id: m.id, title: m.title }
  const out: BookItem[] = []

  // Flights: your two copies of the same flight are one line.
  const groups = new Map<string, Flight[]>()
  for (const f of m.flights) {
    const k = `${f.number}|${f.from}|${f.to}|${f.depart}`
    groups.set(k, [...(groups.get(k) ?? []), f])
  }
  for (const [k, list] of groups) {
    const f = list[0]
    const who = list.length > 1 && new Set(list.map((x) => x.who)).size > 1 ? `${settings.name_a} & ${settings.name_b}` : whoLabel(f.who, settings)
    out.push({ key: `f:${k}`, trip, kind: 'flight', icon: 'plane', label: `Flight ${[f.number, `${f.from} to ${f.to}`].filter(Boolean).join(', ')}`, detail: `${f.depart ? `${fmtShort(f.depart)} ${timeOf(f.depart)}` : 'No time set'}, ${who}`, date: f.depart.slice(0, 10) || m.start_date, booked: list.every(flightBooked), ids: list.map((x) => x.id) })
  }

  for (const s of m.stays) out.push({ key: `s:${s.id}`, trip, cityId: cityOfStay(m, s)?.id, kind: 'stay', icon: 'bed', label: `Stay: ${s.name}`, detail: `${s.city}, ${fmtShort(s.check_in)} to ${fmtShort(s.check_out)}`, date: s.check_in, booked: stayBooked(s), ids: [s.id] })

  m.cities.forEach((c, i) => {
    for (const t of c.transports) {
      const mode = modeOf(t.mode)
      out.push({ key: `r:${t.id}`, trip, cityId: c.id, kind: 'ride', icon: mode.icon, label: `${mode.label}${t.from_name ? ` from ${t.from_name}` : ''} to ${c.name}`, detail: t.depart ? `${fmtShort(t.depart)} ${timeOf(t.depart)}${t.operator ? `, ${t.operator}` : ''}` : `${fmtShort(c.arrive)}, no time set`, date: t.depart.slice(0, 10) || c.arrive, booked: rideBooked(t), ids: [t.id] })
    }
    for (const s of c.spots) {
      if (!s.book) continue
      out.push({ key: `p:${s.id}`, trip, cityId: c.id, kind: 'place', icon: 'ticket', label: s.name, detail: `${c.name}${s.day ? `, ${fmtShort(s.day)}` : ''}`, date: s.day || c.arrive, booked: s.book === 'booked', ids: [s.id] })
    }

    // Gaps
    const sleeps = c.leave > c.arrive
    if (sleeps && !m.stays.some((s) => cityOfStay(m, s)?.id === c.id)) out.push({ key: `gs:${c.id}`, trip, cityId: c.id, kind: 'stay', icon: 'bed', label: `No stay in ${c.name} yet`, detail: `${fmtShort(c.arrive)} to ${fmtShort(c.leave)}`, date: c.arrive, booked: false, missing: true, ids: [] })
    if (i > 0 && !c.transports.length) out.push({ key: `gr:${c.id}`, trip, cityId: c.id, kind: 'ride', icon: 'train', label: `No ride from ${m.cities[i - 1].name} to ${c.name} yet`, detail: fmtShort(c.arrive), date: c.arrive, booked: false, missing: true, ids: [] })
    if (i === 0 && !c.transports.length && !m.flights.length) out.push({ key: `gf:${c.id}`, trip, cityId: c.id, kind: 'flight', icon: 'plane', label: `No flight or ride to ${c.name} yet`, detail: fmtShort(c.arrive), date: c.arrive, booked: false, missing: true, ids: [] })
  })

  return out.sort((a, b) => a.date.localeCompare(b.date))
}

/** The trip with one item marked booked or not. */
export function setBooked(m: Moment, item: BookItem, booked: boolean): Moment {
  const ids = new Set(item.ids)
  if (item.kind === 'flight') return { ...m, flights: m.flights.map((f) => (ids.has(f.id) ? { ...f, booked } : f)) }
  if (item.kind === 'stay') return { ...m, stays: m.stays.map((s) => (ids.has(s.id) ? { ...s, booked } : s)) }
  return {
    ...m,
    cities: m.cities.map((c) => ({
      ...c,
      transports: item.kind === 'ride' ? c.transports.map((t) => (ids.has(t.id) ? { ...t, booked } : t)) : c.transports,
      spots: item.kind === 'place' ? c.spots.map((s): Spot => (ids.has(s.id) ? { ...s, book: booked ? 'booked' : 'needed' } : s)) : c.spots,
    })),
  }
}

/** Everything not booked yet across the trips still ahead of you (and the rest of one under way), soonest first. */
export function toBook(moments: Moment[], settings: Settings, today = todayStr()): BookItem[] {
  return moments
    .filter((m) => (m.end_date ?? m.start_date) >= today && m.cities.length > 0)
    .flatMap((m) => bookingsOf(m, settings))
    .filter((i) => !i.booked && i.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
}
