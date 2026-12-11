/**
 * The outside services the site talks to, in one place. All of them are called straight from the
 * browser. The first five are free and need no key; the two optional ones are switched on by
 * putting a value in the environment (see .env.example).
 */

/** Street map style. OpenFreeMap is free with no key; any MapLibre style address works here. */
export const MAP_STYLE = (import.meta.env.VITE_MAP_STYLE as string | undefined) || 'https://tiles.openfreemap.org/styles/liberty'

/** Optional: a free Pexels key adds stock photos for places Wikipedia has no picture of. */
export const PEXELS_KEY = (import.meta.env.VITE_PEXELS_KEY as string | undefined) || ''

/** Optional: a Google Maps Platform key with the Places API (New) switched on adds hotel pictures beside stays. */
export const GOOGLE_KEY = (import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined) || ''

/** What the storage plan allows in total, for the meter in Settings. Supabase's Free plan gives 1 GB. */
export const STORAGE_LIMIT_GB = Number(import.meta.env.VITE_STORAGE_LIMIT_GB || 1)

export interface Service {
  id: string
  name: string
  provider: string
  terms: string // what "free" means for it
  probe: string // a tiny request that proves it answers
  headers?: Record<string, string>
}

const host = (address: string) => {
  try {
    return new URL(address).host
  } catch {
    return address
  }
}

export const SERVICES: Service[] = [
  { id: 'weather', name: 'Weather', provider: 'Open-Meteo', terms: 'Free for personal use, no key', probe: 'https://api.open-meteo.com/v1/forecast?latitude=51.5&longitude=-0.13&daily=temperature_2m_max&forecast_days=1&timezone=auto' },
  { id: 'cities', name: 'City search', provider: 'Open-Meteo geocoding', terms: 'Free for personal use, no key', probe: 'https://geocoding-api.open-meteo.com/v1/search?name=Paris&count=1' },
  { id: 'spots', name: 'Finding places on the map', provider: 'OpenStreetMap Nominatim', terms: 'Free, no key, at most one search a second', probe: 'https://nominatim.openstreetmap.org/search?q=Eiffel+Tower&format=jsonv2&limit=1' },
  { id: 'pics', name: 'Pictures of places', provider: 'Wikipedia and Wikimedia Commons', terms: 'Free, no key', probe: 'https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&meta=siteinfo&siprop=general' },
  { id: 'map', name: 'Street maps', provider: host(MAP_STYLE) === 'tiles.openfreemap.org' ? 'OpenFreeMap' : host(MAP_STYLE), terms: host(MAP_STYLE) === 'tiles.openfreemap.org' ? 'Free, no key, no request limit' : 'Your own map style', probe: MAP_STYLE },
  ...(PEXELS_KEY
    ? [{ id: 'pexels', name: 'Extra pictures of places', provider: 'Pexels', terms: 'Free key, 200 requests an hour', probe: 'https://api.pexels.com/v1/search?query=paris&per_page=1', headers: { Authorization: PEXELS_KEY } }]
    : []),
]

export interface ProbeResult {
  ok: boolean
  ms: number
  detail: string
}

export async function probe(s: Service): Promise<ProbeResult> {
  const started = performance.now()
  const stop = new AbortController()
  const timer = window.setTimeout(() => stop.abort(), 8000)
  try {
    const res = await fetch(s.probe, { headers: s.headers, signal: stop.signal, cache: 'no-store' })
    const ms = Math.round(performance.now() - started)
    return res.ok ? { ok: true, ms, detail: `Answered in ${ms} ms` } : { ok: false, ms, detail: res.status === 401 || res.status === 403 ? 'Reached, but the key was refused' : res.status === 429 ? 'Reached, but the request limit is used up for now' : `Answered with error ${res.status}` }
  } catch {
    return { ok: false, ms: Math.round(performance.now() - started), detail: 'No answer. It may be blocked on this network, or down.' }
  } finally {
    window.clearTimeout(timer)
  }
}

export const megabytes = (bytes: number) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`)
