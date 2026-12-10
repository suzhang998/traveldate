import type { Flight, Media, Moment, Settings } from './types'
import { haversineKm, normCountry } from './geo'
import { allSpots } from './cities'
import { daysBetween, todayStr, yearOf } from './util'

/** A moment is upcoming until the day it starts. */
export const isUpcoming = (m: Moment, today = todayStr()) => m.start_date > today

export function flightKm(f: Flight): number {
  if (f.from_lat == null || f.from_lng == null || f.to_lat == null || f.to_lng == null) return 0
  return haversineKm([f.from_lng, f.from_lat], [f.to_lng, f.to_lat])
}

export interface Totals {
  past: Moment[] // date order
  upcoming: Moment[] // soonest first
  countries: { name: string; visits: number }[] // most visited first
  cities: string[]
  trips: number
  celebrations: number
  flights: number
  flownKm: number
  nights: number
  spots: number
  photos: number
  videos: number
}

/** Everything the dashboard counts. Only moments that have started are counted. */
export function totals(moments: Moment[], media: Media[]): Totals {
  const today = todayStr()
  const sorted = [...moments].sort((a, b) => a.start_date.localeCompare(b.start_date))
  const past = sorted.filter((m) => !isUpcoming(m, today))
  const upcoming = sorted.filter((m) => isUpcoming(m, today))

  const byCountry = new Map<string, { name: string; visits: number }>()
  const cities = new Map<string, string>()
  let flights = 0
  let flownKm = 0
  let nights = 0
  let spots = 0
  for (const m of past) {
    if (m.country) {
      const key = normCountry(m.country)
      const row = byCountry.get(key) ?? { name: m.country, visits: 0 }
      row.visits++
      byCountry.set(key, row)
    }
    for (const c of m.cities) if (c.name.trim()) cities.set(c.name.trim().toLowerCase(), c.name.trim())
    for (const s of m.stays) {
      if (s.city.trim()) cities.set(s.city.trim().toLowerCase(), s.city.trim())
      if (s.check_in && s.check_out) nights += Math.max(0, daysBetween(s.check_in, s.check_out))
    }
    flights += m.flights.length
    for (const f of m.flights) flownKm += flightKm(f)
    spots += allSpots(m).filter((s) => s.done).length
  }

  const ids = new Set(moments.map((m) => m.id))
  const own = media.filter((x) => x.moment_id && ids.has(x.moment_id))
  return {
    past,
    upcoming,
    countries: [...byCountry.values()].sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name)),
    cities: [...cities.values()].sort(),
    trips: past.filter((m) => m.kind === 'trip').length,
    celebrations: past.filter((m) => m.kind === 'celebration').length,
    flights,
    flownKm: Math.round(flownKm),
    nights,
    spots,
    photos: own.filter((x) => x.kind === 'photo').length,
    videos: own.filter((x) => x.kind === 'video').length,
  }
}

export interface YearStats {
  year: number
  moments: Moment[] // in date order
  trips: number
  celebrations: number
  countries: string[]
  newCountries: string[]
  distanceKm: number
  daysAway: number
  photos: number
  videos: number
  flights: number
  flownKm: number
  nights: number
  spots: number
  busiestMonth: { month: number; moments: number; media: number } | null
  mostPhotographed: { moment: Moment; count: number } | null
  farthest: { moment: Moment; km: number } | null
  media: Media[] // everything from this year's moments, in date order
}

export function yearsWithMoments(moments: Moment[]): number[] {
  const today = todayStr()
  return [...new Set(moments.filter((m) => !isUpcoming(m, today)).map((m) => yearOf(m.start_date)))].sort((a, b) => b - a)
}

export function yearStats(year: number, allMoments: Moment[], allMedia: Media[], settings: Settings): YearStats {
  const today = todayStr()
  const sorted = [...allMoments].filter((m) => !isUpcoming(m, today)).sort((a, b) => a.start_date.localeCompare(b.start_date))
  const moments = sorted.filter((m) => yearOf(m.start_date) === year)
  const ids = new Set(moments.map((m) => m.id))
  const order = new Map(moments.map((m, i) => [m.id, i]))
  const media = allMedia
    .filter((x) => x.moment_id && ids.has(x.moment_id))
    .sort((a, b) => order.get(a.moment_id!)! - order.get(b.moment_id!)! || (a.taken_on ?? '').localeCompare(b.taken_on ?? ''))

  const uniq = (list: Moment[]) => {
    const seen = new Map<string, string>()
    for (const m of list) if (m.country) seen.set(normCountry(m.country), m.country)
    return seen
  }
  const thisYear = uniq(moments)
  const before = uniq(sorted.filter((m) => yearOf(m.start_date) < year))
  const countries = [...thisYear.values()]
  const newCountries = [...thisYear.entries()].filter(([k]) => !before.has(k)).map(([, v]) => v)

  const home: [number, number] | null = settings.home_lat != null && settings.home_lng != null ? [settings.home_lng, settings.home_lat] : null

  const allFlights = moments.flatMap((m) => m.flights)
  const flownKm = allFlights.reduce((n, f) => n + flightKm(f), 0)

  // Distance: flights when they are logged; else round trips from home; else hops between moments.
  let distanceKm = 0
  let farthest: YearStats['farthest'] = null
  if (home) {
    for (const m of moments) {
      const km = haversineKm(home, [m.lng, m.lat])
      distanceKm += km * 2
      if (!farthest || km > farthest.km) farthest = { moment: m, km }
    }
  } else {
    for (let i = 1; i < moments.length; i++) {
      distanceKm += haversineKm([moments[i - 1].lng, moments[i - 1].lat], [moments[i].lng, moments[i].lat])
    }
  }
  if (flownKm > 0) distanceKm = flownKm

  const daysAway = moments.filter((m) => m.kind === 'trip').reduce((n, m) => n + (m.end_date ? daysBetween(m.start_date, m.end_date) + 1 : 1), 0)
  const nights = moments.flatMap((m) => m.stays).reduce((n, s) => n + (s.check_in && s.check_out ? Math.max(0, daysBetween(s.check_in, s.check_out)) : 0), 0)

  const byMonth = Array.from({ length: 12 }, (_, month) => ({ month, moments: 0, media: 0 }))
  for (const m of moments) byMonth[Number(m.start_date.slice(5, 7)) - 1].moments++
  for (const x of media) if (x.taken_on && yearOf(x.taken_on) === year) byMonth[Number(x.taken_on.slice(5, 7)) - 1].media++
  const busiest = [...byMonth].sort((a, b) => b.moments - a.moments || b.media - a.media)[0]

  const counts = new Map<string, number>()
  for (const x of media) counts.set(x.moment_id!, (counts.get(x.moment_id!) ?? 0) + 1)
  let mostPhotographed: YearStats['mostPhotographed'] = null
  for (const m of moments) {
    const c = counts.get(m.id) ?? 0
    if (c > 0 && (!mostPhotographed || c > mostPhotographed.count)) mostPhotographed = { moment: m, count: c }
  }

  return {
    year,
    moments,
    trips: moments.filter((m) => m.kind === 'trip').length,
    celebrations: moments.filter((m) => m.kind === 'celebration').length,
    countries,
    newCountries,
    distanceKm: Math.round(distanceKm),
    daysAway,
    photos: media.filter((x) => x.kind === 'photo').length,
    videos: media.filter((x) => x.kind === 'video').length,
    flights: allFlights.length,
    flownKm: Math.round(flownKm),
    nights,
    spots: moments.flatMap(allSpots).filter((s) => s.done).length,
    busiestMonth: busiest && busiest.moments > 0 ? busiest : null,
    mostPhotographed,
    farthest,
    media,
  }
}
