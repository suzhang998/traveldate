import type { Flight, Moment, Settings, Spot, Stay, Transport } from './types'
import { flightLinks, placeLinks, rideLinks, stayLinks, type BookLink } from './bookingLinks'
import { sureAirport } from './airportSearch'
import { cityOfStay, modeOf } from './cities'
import { haversineKm, type Airport } from './geo'
import { fold } from './places'
import { whoLabel } from './journeys'
import { fmtRange, fmtShort, timeOf, todayStr } from './util'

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
  /** Sites where it can be booked, with the place and dates filled in. Only for what is not booked yet. */
  sites?: BookLink[]
  /** A line shown under the sites, when something would make them more useful. */
  note?: string
}

/** Everything bookable on a trip, in date order, with the gaps. */
/** Closer than this to home and nobody flies there. */
const TOO_NEAR_KM = 150

/**
 * The flights a trip has no trace of yet: the one from home to where the trip starts and the one
 * back from where it ends. A newly made trip has neither, so both are listed (as one return
 * ticket when the trip starts and ends in the same city) until flights are added to it.
 *
 * Nothing is listed for a trip that is clearly not flown to: one whose first city already has a
 * train, bus or drive into it and no flights, or one within driving distance of home. The flight
 * out is not asked for once the trip has begun.
 */
function missingFlights(m: Moment, settings: Settings, airports: Map<string, Airport> | null | undefined, today: string): BookItem[] {
  const end = m.end_date ?? m.start_date
  const first = m.cities[0] ?? { name: m.place, country: m.country, lat: m.lat, lng: m.lng }
  const last = m.cities[m.cities.length - 1] ?? first
  if (!first.name) return []
  const homeName = settings.home_place.split(',')[0].trim()
  const home = homeName && settings.home_lat !== null && settings.home_lng !== null ? { name: homeName, lat: settings.home_lat, lng: settings.home_lng } : null
  // Without a home city there is no telling how far away it is, so only ask for flights on trips, not on an evening out.
  if (!home && (m.kind !== 'trip' || fold(homeName) === fold(first.name))) return []
  if (home && [first, last].every((c) => fold(c.name) === fold(home.name) || haversineKm([home.lng, home.lat], [c.lng, c.lat]) < TOO_NEAR_KM)) return []
  if (!m.flights.length && m.cities[0]?.transports.length) return [] // going by train or car

  // A flight in the first half of the trip is the way there; one in the second half, the way back.
  const days = m.flights.map((f) => f.depart.slice(0, 10) || m.start_date)
  const mid = new Date((Date.parse(m.start_date) + Date.parse(end)) / 2).toISOString().slice(0, 10)
  const journeys = new Set(m.flights.map((f) => `${f.from}|${f.to}|${f.depart.slice(0, 10)}`)).size
  const out = days.some((d) => d <= mid) || !!m.cities[0]?.transports.length
  const back = m.start_date === end ? journeys >= 2 : days.some((d) => d > mid)
  const needOut = !out && m.start_date >= today
  const needBack = !back && end >= today
  if (!needOut && !needBack) return []

  const port = (c: { name: string; lat: number; lng: number }) => (airports ? sureAirport(airports, c) : null)
  const homePort = home ? port(home) : null
  const codes = (c: typeof first, reverse = false): [string, string] | undefined => {
    const there = port(c)
    return homePort && there ? (reverse ? [there, homePort] : [homePort, there]) : undefined
  }
  const trip = { id: m.id, title: m.title }
  const from = homeName ? `, from ${homeName}` : ''
  const base = { trip, kind: 'flight' as const, icon: 'plane', booked: false, missing: true, ids: [] as string[], ...(homeName ? {} : { note: 'Set your home city in Settings and these searches open with where you fly from filled in.' }) }
  if (needOut && needBack && fold(first.name) === fold(last.name) && m.start_date < end) {
    return [{ ...base, key: `gf:${m.id}`, cityId: m.cities[0]?.id, label: `No flights to ${first.name} and back yet`, detail: `${fmtRange(m.start_date, end)}${from}`, date: m.start_date, sites: flightLinks(homeName, first.name, m.start_date, codes(first), end) }]
  }
  const list: BookItem[] = []
  if (needOut) list.push({ ...base, key: `gf:${m.id}`, cityId: m.cities[0]?.id, label: `No flight to ${first.name} yet`, detail: `${fmtShort(m.start_date)}${from}`, date: m.start_date, sites: flightLinks(homeName, first.name, m.start_date, codes(first)) })
  if (needBack) list.push({ ...base, key: `gb:${m.id}`, cityId: m.cities[m.cities.length - 1]?.id, label: `No flight home from ${last.name} yet`, detail: `${fmtShort(end)}${homeName ? `, to ${homeName}` : ''}`, date: end, sites: flightLinks(last.name, homeName || 'home', end, codes(last, true)) })
  return list
}

/**
 * Everything on a trip that needs booking. `airports` is the built-in airport list when it has
 * been loaded: with it, flight searches open with both airports filled in.
 */
export function bookingsOf(m: Moment, settings: Settings, airports?: Map<string, Airport> | null, today = todayStr()): BookItem[] {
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
    const booked = list.every(flightBooked)
    const day = f.depart.slice(0, 10) || m.start_date
    out.push({ key: `f:${k}`, trip, kind: 'flight', icon: 'plane', label: `Flight ${[f.number, `${f.from} to ${f.to}`].filter(Boolean).join(', ')}`, detail: `${f.depart ? `${fmtShort(f.depart)} ${timeOf(f.depart)}` : 'No time set'}, ${who}`, date: day, booked, ids: list.map((x) => x.id), ...(booked ? {} : { sites: flightLinks(f.from_city || f.from, f.to_city || f.to, day, f.from.length === 3 && f.to.length === 3 ? [f.from, f.to] : undefined) }) })
  }

  for (const s of m.stays) {
    const c = cityOfStay(m, s)
    const booked = stayBooked(s)
    out.push({ key: `s:${s.id}`, trip, cityId: c?.id, kind: 'stay', icon: 'bed', label: `Stay: ${s.name}`, detail: `${s.city}, ${fmtShort(s.check_in)} to ${fmtShort(s.check_out)}`, date: s.check_in, booked, ids: [s.id], ...(booked ? {} : { sites: stayLinks(c?.name || s.city, c?.country ?? '', s.check_in, s.check_out) }) })
  }

  m.cities.forEach((c, i) => {
    for (const t of c.transports) {
      const mode = modeOf(t.mode)
      const booked = rideBooked(t)
      const day = t.depart.slice(0, 10) || c.arrive
      const from = i > 0 && (!t.from_name || t.from_name === m.cities[i - 1].name) ? m.cities[i - 1] : { name: t.from_name || 'somewhere', country: '' }
      out.push({ key: `r:${t.id}`, trip, cityId: c.id, kind: 'ride', icon: mode.icon, label: `${mode.label}${t.from_name ? ` from ${t.from_name}` : ''} to ${c.name}`, detail: t.depart ? `${fmtShort(t.depart)} ${timeOf(t.depart)}${t.operator ? `, ${t.operator}` : ''}` : `${fmtShort(c.arrive)}, no time set`, date: day, booked, ids: [t.id], ...(booked ? {} : { sites: rideLinks(from, c, day, t.mode) }) })
    }
    for (const s of c.spots) {
      if (!s.book) continue
      out.push({ key: `p:${s.id}`, trip, cityId: c.id, kind: 'place', icon: 'ticket', label: s.name, detail: `${c.name}${s.day ? `, ${fmtShort(s.day)}` : ''}`, date: s.day || c.arrive, booked: s.book === 'booked', ids: [s.id], ...(s.book === 'needed' ? { sites: placeLinks(s.name, c.name, s.kind === 'food', s.day || undefined) } : {}) })
    }

    // Gaps
    const sleeps = c.leave > c.arrive
    if (sleeps && !m.stays.some((s) => cityOfStay(m, s)?.id === c.id)) out.push({ key: `gs:${c.id}`, trip, cityId: c.id, kind: 'stay', icon: 'bed', label: `No stay in ${c.name} yet`, detail: `${fmtShort(c.arrive)} to ${fmtShort(c.leave)}`, date: c.arrive, booked: false, missing: true, ids: [], sites: stayLinks(c.name, c.country, c.arrive, c.leave) })
    if (i > 0 && !c.transports.length) out.push({ key: `gr:${c.id}`, trip, cityId: c.id, kind: 'ride', icon: 'train', label: `No ride from ${m.cities[i - 1].name} to ${c.name} yet`, detail: fmtShort(c.arrive), date: c.arrive, booked: false, missing: true, ids: [], sites: rideLinks(m.cities[i - 1], c, c.arrive) })
  })

  out.push(...missingFlights(m, settings, airports, today))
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
export function toBook(moments: Moment[], settings: Settings, today = todayStr(), airports?: Map<string, Airport> | null): BookItem[] {
  return moments
    .filter((m) => (m.end_date ?? m.start_date) >= today)
    .flatMap((m) => bookingsOf(m, settings, airports, today))
    .filter((i) => !i.booked && i.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
}
