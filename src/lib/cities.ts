import type { CityStop, Media, Mode, Moment, Spot, Stay, Transport } from './types'
import type { ColorName } from './colors'
import { normCountry } from './geo'
import { daysBetween, todayStr, uid } from './util'

export const MODES: { value: Mode; label: string; icon: string; color: ColorName; verb: string }[] = [
  { value: 'train', label: 'Train', icon: 'train', color: 'violet', verb: 'by train' },
  { value: 'bus', label: 'Bus', icon: 'bus', color: 'tangerine', verb: 'by bus' },
  { value: 'car', label: 'Car', icon: 'car', color: 'jade', verb: 'by car' },
  { value: 'ferry', label: 'Ferry', icon: 'ferry', color: 'azure', verb: 'by ferry' },
  { value: 'metro', label: 'Metro or tram', icon: 'train', color: 'pink', verb: 'by metro' },
  { value: 'flight', label: 'Domestic flight', icon: 'plane', color: 'azure', verb: 'by plane' },
  { value: 'other', label: 'Something else', icon: 'pin', color: 'sun', verb: '' },
]
export const modeOf = (m: Mode) => MODES.find((x) => x.value === m) ?? MODES[MODES.length - 1]

/**
 * Brings a trip saved by an older version up to date: every trip has at least one city
 * (made from its own place and dates), and loose places move into the first city.
 */
export function normalizeMoment(m: Moment): Moment {
  const flights = (m.flights ?? []).map((f) => ({ ...f, who: f.who ?? 'both' }))
  const fill = (s: Spot): Spot => ({ ...s, note: s.note ?? '', lat: s.lat ?? null, lng: s.lng ?? null, photo_id: s.photo_id ?? null, web_pic: s.web_pic ?? true, day: s.day ?? null })
  // Places read from a PDF by an earlier version carry their day at the start of the note
  // ("Wed 23 Dec · 19:30 · Dinner, booked"). Move it into the place's own day.
  const dated = (s: Spot, c: CityStop): Spot => {
    if (s.day) return s
    const m = s.note.match(/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?: · |$)/)
    if (!m || !c.arrive) return s
    const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(m[2]) + 1
    const tail = `-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}`
    const day = [c.arrive.slice(0, 4), (c.leave || c.arrive).slice(0, 4)].map((y) => y + tail).find((d) => d >= c.arrive && d <= (c.leave || c.arrive))
    return day ? { ...s, day, note: s.note.slice(m[0].length) } : s
  }
  const loose: Spot[] = (m.spots ?? []).map(fill)
  let cities: CityStop[] = (m.cities ?? []).map((c) => ({
    ...c,
    note: c.note ?? '',
    transports: c.transports ?? [],
    spots: (c.spots ?? []).map(fill).map((s) => dated(s, c)),
  }))
  if (!cities.length) {
    cities = [{ id: uid(), name: m.place || m.country || 'Somewhere', country: m.country, lat: m.lat, lng: m.lng, arrive: m.start_date, leave: m.end_date ?? m.start_date, note: '', transports: [], spots: [] }]
  }
  if (loose.length) cities = cities.map((c, i) => (i === 0 ? { ...c, spots: [...c.spots, ...loose] } : c))
  cities.sort((a, b) => a.arrive.localeCompare(b.arrive))
  return { ...m, flights, stays: m.stays ?? [], cities, spots: [] }
}

export const allSpots = (m: Moment): Spot[] => m.cities.flatMap((c) => c.spots)
export const cityNights = (c: CityStop) => (c.arrive && c.leave ? Math.max(0, daysBetween(c.arrive, c.leave)) : 0)
export const cityKey = (c: { name: string; country: string }) => `${normCountry(c.country)}|${c.name.trim().toLowerCase()}`

/**
 * The city a stay belongs to: the one with the same name (the one whose dates fit, if you pass
 * through a city twice), else the city you were in on check-in day, else the first city.
 */
export function cityOfStay(m: Moment, stay: Stay): CityStop {
  const inDates = (c: CityStop) => stay.check_in >= c.arrive && stay.check_in <= c.leave
  const named = m.cities.filter((c) => c.name.trim().toLowerCase() === stay.city.trim().toLowerCase())
  if (named.length === 1) return named[0]
  if (named.length > 1) return named.find(inDates) ?? named[0]
  return m.cities.find((c) => stay.check_in >= c.arrive && stay.check_in < c.leave) ?? m.cities.find(inDates) ?? m.cities[0]
}

export const staysForCity = (m: Moment, city: CityStop): Stay[] => m.stays.filter((s) => cityOfStay(m, s).id === city.id)

/** Photos and videos taken while you were in a city, going by their dates. */
export function mediaForCity(m: Moment, city: CityStop, media: Media[]): Media[] {
  const own = media.filter((x) => x.moment_id === m.id)
  if (m.cities.length === 1) return own
  return own.filter((x) => x.taken_on && x.taken_on >= city.arrive && x.taken_on <= city.leave)
}

/** Where a journey into a city starts, with coordinates if they are known. */
export function legFrom(t: Transport): [number, number] | null {
  return t.from_lat != null && t.from_lng != null ? [t.from_lng, t.from_lat] : null
}

export function duration(depart: string, arrive: string): string {
  if (depart.length < 16 || arrive.length < 16) return ''
  const mins = Math.round((+new Date(arrive) - +new Date(depart)) / 60000)
  if (!(mins > 0) || mins > 60 * 48) return ''
  const h = Math.floor(mins / 60)
  return h ? `${h} h ${String(mins % 60).padStart(2, '0')} min` : `${mins} min`
}

export interface CityVisit {
  moment: Moment
  city: CityStop
  upcoming: boolean
}

export interface CityGroup {
  key: string
  name: string
  lat: number
  lng: number
  visits: CityVisit[] // soonest upcoming first, then most recent
}

export interface CountryGroup {
  key: string
  name: string
  cities: CityGroup[]
  moments: Moment[] // newest first, upcoming on top
  upcoming: number
}

/** Every trip filed under the countries it touches, with its cities merged by name. */
export function byCountry(moments: Moment[]): CountryGroup[] {
  const today = todayStr()
  const groups = new Map<string, CountryGroup>()
  for (const m of moments) {
    const upcoming = m.start_date > today
    for (const c of m.cities) {
      const country = c.country || m.country || 'Somewhere'
      const key = normCountry(country)
      let g = groups.get(key)
      if (!g) groups.set(key, (g = { key, name: country, cities: [], moments: [], upcoming: 0 }))
      if (!g.moments.includes(m)) {
        g.moments.push(m)
        if (upcoming) g.upcoming++
      }
      const ck = cityKey({ name: c.name, country })
      let cg = g.cities.find((x) => x.key === ck)
      if (!cg) g.cities.push((cg = { key: ck, name: c.name, lat: c.lat, lng: c.lng, visits: [] }))
      cg.visits.push({ moment: m, city: c, upcoming })
    }
  }
  const rank = (m: Moment) => (m.start_date > today ? `1${String(99999999 - Number(m.start_date.replace(/-/g, '')))}` : `0${m.start_date}`)
  for (const g of groups.values()) {
    g.moments.sort((a, b) => rank(b).localeCompare(rank(a)))
    for (const c of g.cities) c.visits.sort((a, b) => rank(b.moment).localeCompare(rank(a.moment)))
  }
  // Countries with something coming up first, then by most recent visit.
  return [...groups.values()].sort((a, b) => Number(b.upcoming > 0) - Number(a.upcoming > 0) || rank(b.moments[0]).localeCompare(rank(a.moments[0])))
}
