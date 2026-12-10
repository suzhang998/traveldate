import { feature } from 'topojson-client'
import { geoContains } from 'd3-geo'
import type { Feature, FeatureCollection, Geometry } from 'geojson'
import world from 'world-atlas/countries-110m.json'

export type CountryFeature = Feature<Geometry, { name: string }>

const collection = feature(world as any, (world as any).objects.countries) as unknown as FeatureCollection<Geometry, { name: string }>

export const countries: CountryFeature[] = collection.features

/** The map's country names differ slightly from everyday ones. */
const ALIASES: Record<string, string> = {
  'united states': 'united states of america',
  usa: 'united states of america',
  us: 'united states of america',
  uk: 'united kingdom',
  'great britain': 'united kingdom',
  england: 'united kingdom',
  scotland: 'united kingdom',
  wales: 'united kingdom',
  'czech republic': 'czechia',
  'south korea': 'south korea',
  'republic of korea': 'south korea',
  'ivory coast': "côte d'ivoire",
  uae: 'united arab emirates',
  türkiye: 'turkey',
  'dominican republic': 'dominican rep.',
  'bosnia and herzegovina': 'bosnia and herz.',
}

export function normCountry(name: string): string {
  const n = name.trim().toLowerCase()
  return ALIASES[n] ?? n
}

export function countryAt(lng: number, lat: number): string {
  for (const f of countries) {
    if (geoContains(f as any, [lng, lat])) return f.properties.name
  }
  return ''
}

export function haversineKm(a: [number, number], b: [number, number]): number {
  const toRad = (x: number) => (x * Math.PI) / 180
  const [lng1, lat1] = a
  const [lng2, lat2] = b
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.asin(Math.sqrt(h))
}

export interface PlaceHit {
  name: string
  country: string
  region: string
  lat: number
  lng: number
}

/** Place search through Open-Meteo's free geocoder (no key needed). */
export async function searchPlaces(q: string): Promise<PlaceHit[]> {
  const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&format=json&name=${encodeURIComponent(q)}`)
  if (!res.ok) throw new Error('Place search is unavailable')
  const json = await res.json()
  return (json.results ?? []).map((r: any) => ({
    name: r.name,
    country: r.country ?? '',
    region: r.admin1 ?? '',
    lat: r.latitude,
    lng: r.longitude,
  }))
}

export interface Airport {
  code: string
  name: string
  lat: number
  lng: number
  large: boolean // a major airport, as opposed to a regional one
  country: string // two-letter country code
}

let airportIndex: Promise<Map<string, Airport>> | null = null

/** The built-in airport list (about 3,700 airports), loaded on first use. */
export function loadAirports(): Promise<Map<string, Airport>> {
  airportIndex ??= import('./airports.json').then((mod) => {
    const map = new Map<string, Airport>()
    for (const row of mod.default as string[]) {
      const [c, name, lat, lng, size, country] = row.split('|')
      map.set(c, { code: c, name, lat: Number(lat), lng: Number(lng), large: size === 'L', country: country ?? '' })
    }
    return map
  })
  return airportIndex
}

/** Looks up an airport by its three-letter code. */
export function findAirport(code: string): Promise<Airport | null> {
  return loadAirports().then((m) => m.get(code.trim().toUpperCase()) ?? null)
}

export interface SpotHit {
  name: string
  detail: string
  lat: number
  lng: number
}

/**
 * Finds a landmark, restaurant or street near a city through OpenStreetMap's Nominatim search
 * (free, no key; meant for occasional lookups like these, not bulk use).
 */
export async function searchSpots(q: string, near: { lat: number; lng: number }): Promise<SpotHit[]> {
  const box = [near.lng - 0.6, near.lat + 0.6, near.lng + 0.6, near.lat - 0.6].map((n) => n.toFixed(3)).join(',')
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&viewbox=${box}&bounded=1&q=${encodeURIComponent(q)}`)
  if (!res.ok) throw new Error('Place search is unavailable')
  const rows = (await res.json()) as { name?: string; display_name: string; lat: string; lon: string }[]
  return rows.map((r) => ({
    name: r.name || r.display_name.split(',')[0],
    detail: r.display_name.split(',').slice(1, 3).join(',').trim(),
    lat: Number(r.lat),
    lng: Number(r.lon),
  }))
}
