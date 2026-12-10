import type { Flight, Moment, Settings, Who } from './types'
import { addDays } from './util'

/** One flight on the way to a trip, ready to animate. */
export interface Leg {
  who: Who
  from: [number, number] // [lng, lat]
  to: [number, number]
  fromCode: string
  fromCity: string
  toCode: string
  toCity: string
  /** The share of the animation this leg plays in, so connections fly one after another. */
  slot: [number, number]
}

const hasCoords = (f: Flight) => f.from_lat != null && f.from_lng != null && f.to_lat != null && f.to_lng != null

/**
 * The flights that brought each person to a trip: everything departing in its first half
 * (or on or before the day it starts, for a one-day moment). Return flights are left out.
 */
export function outboundLegs(m: Moment): Leg[] {
  const end = m.end_date ?? m.start_date
  const span = Math.max(0, Math.round((+new Date(end) - +new Date(m.start_date)) / 86400000))
  const cutoff = addDays(m.start_date, Math.floor(span / 2))
  const out: Leg[] = []
  for (const who of ['a', 'b', 'both'] as Who[]) {
    const mine = m.flights
      .filter((f) => (f.who ?? 'both') === who && hasCoords(f) && f.depart.slice(0, 10) <= cutoff)
      .sort((x, y) => x.depart.localeCompare(y.depart))
    mine.forEach((f, i) => {
      out.push({
        who,
        from: [f.from_lng!, f.from_lat!],
        to: [f.to_lng!, f.to_lat!],
        fromCode: f.from,
        fromCity: f.from_city || f.from,
        toCode: f.to,
        toCity: f.to_city || f.to,
        slot: [i / mine.length, (i + 1) / mine.length],
      })
    })
  }
  return out
}

export function whoLabel(who: Who, settings: Settings): string {
  return who === 'a' ? settings.name_a : who === 'b' ? settings.name_b : `${settings.name_a} & ${settings.name_b}`
}

/** One sentence on who flew from where: "Saura flew in from London, Sabrina from Toronto, to meet in Lisbon." */
export function journeyCaption(m: Moment, legs: Leg[], settings: Settings, upcoming = false): string {
  const origin = (who: Who) => legs.find((l) => l.who === who)?.fromCity
  const a = origin('a')
  const b = origin('b')
  const both = origin('both')
  const A = settings.name_a
  const B = settings.name_b
  const fly = upcoming ? 'fly' : 'flew'
  const flies = upcoming ? 'flies' : 'flew'
  if (a && b) {
    if (a === b) return `${A} and ${B} ${fly} in from ${a} on separate flights to ${m.place}.`
    return `${A} ${flies} in from ${a}, ${B} from ${b}, to meet in ${m.place}.`
  }
  if (a) return `${A} ${flies} from ${a} to meet ${B} in ${m.place}.`
  if (b) return `${B} ${flies} from ${b} to meet ${A} in ${m.place}.`
  if (both) return `${A} and ${B} ${fly} from ${both} to ${m.place} together.`
  return ''
}
