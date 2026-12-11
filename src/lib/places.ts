import { countryAt, haversineKm, searchPlaces } from './geo'

/** A city from the built-in list (about 7,900 cities of 50,000 people or more), or from the online search. */
export interface CityHit {
  name: string
  country: string
  lat: number
  lng: number
}

interface Row {
  name: string
  key: string // lower-case, accents removed
  cc: string
  lat: number
  lng: number
}

export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()

let list: Promise<Row[]> | null = null

/** The list is ordered biggest city first, so the first match for a name is the best-known one. */
export function loadCities(): Promise<Row[]> {
  list ??= import('./cities-list.json').then((mod) =>
    (mod.default as string[]).map((row) => {
      const [name, cc, lat, lng] = row.split('|')
      return { name, key: fold(name), cc, lat: Number(lat), lng: Number(lng) }
    }),
  )
  return list
}

function countryName(row: Row): string {
  const onMap = countryAt(row.lng, row.lat)
  if (onMap) return onMap
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(row.cc) ?? row.cc
  } catch {
    return row.cc
  }
}

/** The two-letter code of the country a point is in, taken from the nearest city in the built-in list. */
export async function countryCodeAt(lat: number, lng: number): Promise<string> {
  const rows = await loadCities()
  let best = ''
  let near = Infinity
  for (const r of rows) {
    const d = (r.lat - lat) ** 2 + ((r.lng - lng) * Math.cos((lat * Math.PI) / 180)) ** 2
    if (d < near) {
      near = d
      best = r.cc
    }
  }
  return best
}

const toHit = (row: Row): CityHit => ({ name: row.name, country: countryName(row), lat: row.lat, lng: row.lng })

/** Cities whose name starts with what was typed, then ones that contain it. Works offline. */
export async function suggestCities(typed: string, limit = 6): Promise<CityHit[]> {
  const q = fold(typed)
  if (q.length < 2) return []
  const rows = await loadCities()
  // An exact name comes first (Porto before Porto Alegre), then the biggest cities that start with it.
  const starts = [...rows.filter((r) => r.key === q), ...rows.filter((r) => r.key !== q && r.key.startsWith(q))]
  const rest = starts.length < limit ? rows.filter((r) => !r.key.startsWith(q) && r.key.includes(q)) : []
  return [...starts, ...rest].slice(0, limit).map(toHit)
}

/** Smaller towns are not in the built-in list, so this asks the online geocoder. */
export async function searchCitiesOnline(typed: string): Promise<CityHit[]> {
  const hits = await searchPlaces(typed)
  return hits.map((h) => ({ name: h.name, country: countryAt(h.lng, h.lat) || h.country, lat: h.lat, lng: h.lng }))
}

/** An index for spotting city names inside a document: folded name -> the candidates, biggest first. */
export async function cityIndex(): Promise<{ byName: Map<string, Row[]>; toHit: (row: Row) => CityHit; maxWords: number }> {
  const rows = await loadCities()
  const byName = new Map<string, Row[]>()
  let maxWords = 1
  for (const r of rows) {
    const hit = byName.get(r.key)
    if (hit) hit.push(r)
    else byName.set(r.key, [r])
    maxWords = Math.max(maxWords, r.key.split(' ').length)
  }
  return { byName, toHit, maxWords: Math.min(maxWords, 4) }
}

// Words that are also city names but, in an itinerary or ticket, almost never mean the city.
export const NOT_CITIES = new Set(['march', 'may', 'sun', 'mon', 'day', 'bar', 'of', 'same', 'deal', 'hotel', 'bath', 'reading', 'mobile', 'male', 'sale', 'man', 'best', 'early', 'free', 'home', 'union', 'university', 'central', 'victoria', 'santa', 'san', 'bus', 'york', 'date', 'time', 'gate', 'seat', 'class', 'economy', 'terminal', 'boarding', 'flight', 'passenger', 'ticket', 'air', 'airlines', 'airways', 'international', 'airport'])

export type CityFinder = (text: string, near: CityHit | null) => CityHit[]

/** Returns a function that spots city names in a piece of text, in reading order. Capitalised words only, longest name first. */
export async function cityFinder(): Promise<{ find: CityFinder; byName: Map<string, Row[]>; toHit: (row: Row) => CityHit }> {
  const { byName, toHit, maxWords } = await cityIndex()
  const near2 = (rows: Row[], near: CityHit) => [...rows].sort((a, b) => haversineKm([a.lng, a.lat], [near.lng, near.lat]) - haversineKm([b.lng, b.lat], [near.lng, near.lat]))[0]
  const find: CityFinder = (text, near) => {
    const words = [...text.matchAll(/[\p{L}'’.-]+/gu)].map((m) => m[0])
    const out: CityHit[] = []
    for (let i = 0; i < words.length; i++) {
      for (let n = Math.min(maxWords, words.length - i); n >= 1; n--) {
        const phrase = words.slice(i, i + n).join(' ')
        if (!/^\p{Lu}/u.test(phrase)) continue
        const key = fold(phrase.replace(/[.’']/g, ''))
        if (n === 1 && NOT_CITIES.has(key)) continue
        const rows = byName.get(key)
        if (!rows) continue
        // Several cities share a name: stay close to where the trip already is.
        const pick = near ? near2(rows, near) : rows[0]
        const far = near && haversineKm([pick.lng, pick.lat], [near.lng, near.lat]) > 4500 && rows.length > 1
        out.push(toHit(far ? rows[0] : pick))
        i += n - 1
        break
      }
    }
    return out
  }
  return { find, byName, toHit }
}
