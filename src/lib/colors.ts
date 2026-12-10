import type { Moment, SpotKind } from './types'
import { normCountry } from './geo'
import { hashStr, todayStr } from './util'

/** The six brand colors. Each kind of thing on the site keeps one color everywhere. */
export const COLOR = {
  pink: '#ff4d8d', // photos
  tangerine: '#ff8b3d', // countries
  sun: '#ffc83d', // what is coming up
  jade: '#19c29b', // places
  azure: '#2d8cff', // flights
  violet: '#7c4dff', // stays
} as const

export type ColorName = keyof typeof COLOR

const COUNTRY_CYCLE: ColorName[] = ['pink', 'tangerine', 'sun', 'jade', 'violet']

/**
 * One color per visited country, handed out in the order you first went there,
 * so the map and the "most visited" chart always agree.
 */
export function countryColors(moments: Moment[]): Map<string, ColorName> {
  const today = todayStr()
  const out = new Map<string, ColorName>()
  const sorted = [...moments].filter((m) => m.country && m.start_date <= today).sort((a, b) => a.start_date.localeCompare(b.start_date))
  for (const m of sorted) {
    const key = normCountry(m.country)
    if (!out.has(key)) out.set(key, COUNTRY_CYCLE[out.size % COUNTRY_CYCLE.length])
  }
  return out
}

/** A stable color for a moment, used for its poster block when it has no photo. */
export function momentColor(m: Moment): ColorName {
  const names = Object.keys(COLOR) as ColorName[]
  return names[hashStr(m.id + m.title) % names.length]
}

export const SPOT_KINDS: { value: SpotKind; label: string; color: ColorName }[] = [
  { value: 'sight', label: 'Sight', color: 'azure' },
  { value: 'food', label: 'Food and drink', color: 'tangerine' },
  { value: 'nature', label: 'Nature', color: 'jade' },
  { value: 'culture', label: 'Art and culture', color: 'violet' },
  { value: 'night', label: 'Night out', color: 'pink' },
  { value: 'other', label: 'Something else', color: 'sun' },
]
