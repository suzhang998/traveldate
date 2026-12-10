import { feature } from 'topojson-client'
import { geoArea, geoContains } from 'd3-geo'
import type { Feature, FeatureCollection, Geometry, Polygon } from 'geojson'
import { countries, normCountry, type CountryFeature } from './geo'

let detailed: Promise<CountryFeature[]> | null = null

/** Finer country shapes for the close-up maps (about 750 KB, loaded the first time one is shown). */
export function loadDetail(): Promise<CountryFeature[]> {
  detailed ??= import('world-atlas/countries-50m.json').then((mod) => {
    const world = mod.default as any
    return (feature(world, world.objects.countries) as unknown as FeatureCollection<Geometry, { name: string }>).features
  })
  return detailed
}

export const coarse = countries

export function findCountry(list: CountryFeature[], name: string): CountryFeature | null {
  const key = normCountry(name)
  return list.find((f) => normCountry(f.properties.name) === key) ?? null
}

/**
 * The part of a country to frame: the landmass holding the given point, so France is not
 * stretched to reach French Guiana and the United States is not shrunk by Alaska.
 */
export function mainland(f: CountryFeature, near: [number, number] | null): Feature<Polygon> | CountryFeature {
  if (f.geometry.type !== 'MultiPolygon') return f
  const parts = f.geometry.coordinates.map((coordinates) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates } }))
  if (near) {
    const hit = parts.find((p) => geoContains(p, near))
    if (hit) return hit
  }
  return parts.sort((a, b) => geoArea(b) - geoArea(a))[0]
}
