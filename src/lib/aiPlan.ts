import type { AiAddition, AiCity, AiPlace, AiPlan } from './ai'
import type { Moment, Spot } from './types'
import { cityFinder, fold, searchCitiesOnline, type CityHit } from './places'
import type { DraftPlan } from './planParse'
import { addDays, uid } from './util'

/** A city from the assistant's plan, with where it is on the map (null when it could not be found). */
export interface Located {
  city: AiCity
  hit: CityHit | null
}

const seen = new Map<string, CityHit | null>()

/** Finds each city of a plan on the map: the built-in city list first, then the online search. */
export async function locatePlan(plan: AiPlan): Promise<Located[]> {
  const { byName, toHit } = await cityFinder()
  const out: Located[] = []
  for (const city of plan.cities) {
    const key = `${fold(city.name)}|${fold(city.country)}`
    if (!seen.has(key)) {
      const rows = byName.get(fold(city.name.replace(/[.’']/g, ''))) ?? []
      const want = fold(city.country)
      let hit: CityHit | null = rows.map(toHit).find((h) => want && (fold(h.country).includes(want) || want.includes(fold(h.country)))) ?? (rows[0] && !want ? toHit(rows[0]) : null)
      if (!hit) {
        try {
          hit = (await searchCitiesOnline(`${city.name}, ${city.country}`))[0] ?? (await searchCitiesOnline(city.name))[0] ?? null
        } catch {
          hit = rows[0] ? toHit(rows[0]) : null
        }
      }
      seen.set(key, hit)
    }
    out.push({ city, hit: seen.get(key) ?? null })
  }
  return out
}

export interface PlanDay {
  n: number
  date: string
  places: AiPlace[]
}
export interface PlanStop extends Located {
  arrive: string
  leave: string
  days: PlanDay[]
  anyDay: AiPlace[]
}

/** The plan laid out on the calendar from a first day: each city's dates, and its places under their days. */
export function planStops(located: Located[], start: string): PlanStop[] {
  let day = start
  return located.map((l) => {
    const arrive = day
    const leave = addDays(arrive, l.city.nights)
    day = leave
    const last = l.city.nights + 1
    const days: PlanDay[] = []
    for (let n = 1; n <= last; n++) {
      const places = l.city.places.filter((p) => Math.min(p.day, last) === n)
      if (places.length) days.push({ n, date: addDays(arrive, n - 1), places })
    }
    return { ...l, arrive, leave, days, anyDay: l.city.places.filter((p) => p.day < 1) }
  })
}

/** The assistant's plan as a draft trip, ready to be saved. Cities that were not found on the map are left out. */
export function toDraft(plan: AiPlan, located: Located[], start: string): DraftPlan {
  const stops = planStops(located.filter((l) => l.hit), start)
  const cities = stops.map((s, i) => ({
    ...s.hit!,
    arrive: s.arrive,
    leave: s.leave,
    rides: i > 0 ? [{ mode: s.city.arrive_by, depart: '', arrive: '', note: 'Not booked yet.' }] : [],
    spots: [...s.days.flatMap((d) => d.places.map((p) => ({ name: p.name, kind: p.kind, note: p.note, day: d.date }))), ...s.anyDay.map((p) => ({ name: p.name, kind: p.kind, note: p.note, day: '' }))],
    stay: s.city.stay,
    stayNote: '',
  }))
  return {
    title: plan.title || `Trip to ${[...new Set(cities.map((c) => c.country))].join(' and ')}`,
    start,
    end: stops.length ? stops[stops.length - 1].leave : start,
    cities,
    flights: [],
    undated: false,
    unplaced: [],
    skipped: [],
    guessedAirports: [],
  }
}

/** A place put into an existing trip by the chat, remembered so it can be taken out again. */
export interface MergedPlace {
  spotId: string
  cityId: string
  city: string
  date: string // '' for any day
  name: string
  kind: AiAddition['kind']
  note: string
}

/**
 * Adds places to a trip you already have, without touching anything else on it. Each place goes
 * to the city it names (or, when it names none, the city you are in on its date), under its day
 * when that day is within your stay there. Places already on the trip, and ones that fit no city,
 * are skipped and reported.
 */
export function mergePlaces(trip: Moment, adds: AiAddition[]): { moment: Moment; added: MergedPlace[]; skipped: string[] } {
  const cities = trip.cities.map((c) => ({ ...c, spots: [...c.spots] }))
  const added: MergedPlace[] = []
  const skipped: string[] = []
  for (const a of adds) {
    const byName = cities.filter((c) => fold(c.name) === fold(a.city) || fold(c.name).includes(fold(a.city)) || (a.city && fold(a.city).includes(fold(c.name))))
    const byDate = a.date ? cities.filter((c) => c.arrive <= a.date && a.date <= c.leave) : []
    // A named city must be one of this trip's; only a place with no city goes by its date.
    const city = a.city.trim() ? byName.find((c) => byDate.includes(c)) ?? byName[0] : byDate[0] ?? (cities.length === 1 ? cities[0] : undefined)
    if (!city) {
      skipped.push(`${a.name} (${a.city.trim() ? `${a.city} is not on this trip` : 'no city of this trip fits'})`)
      continue
    }
    if (city.spots.some((s) => fold(s.name) === fold(a.name))) {
      skipped.push(`${a.name} (already on the trip)`)
      continue
    }
    const day = a.date && city.arrive <= a.date && a.date <= city.leave ? a.date : null
    const spot: Spot = { id: uid(), name: a.name, kind: a.kind, done: false, note: a.note, lat: null, lng: null, photo_id: null, web_pic: true, day }
    city.spots.push(spot)
    added.push({ spotId: spot.id, cityId: city.id, city: city.name, date: day ?? '', name: a.name, kind: a.kind, note: a.note })
  }
  return { moment: { ...trip, cities }, added, skipped }
}

/** Takes places the chat added back out of a trip. */
export function unmergePlaces(trip: Moment, placed: MergedPlace[]): Moment {
  const ids = new Set(placed.map((p) => p.spotId))
  return { ...trip, cities: trip.cities.map((c) => ({ ...c, spots: c.spots.filter((s) => !ids.has(s.id)) })) }
}
