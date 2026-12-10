import { countryAt, searchPlaces } from './geo'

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

const toHit = (row: Row): CityHit => ({ name: row.name, country: countryName(row), lat: row.lat, lng: row.lng })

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
