import { GOOGLE_KEY } from './services'
import type { PlacePic } from './placePics'

/**
 * A photo of a hotel (or any named place) from Google Places, used for the picture beside a stay.
 * Only runs when VITE_GOOGLE_MAPS_KEY is set. Two requests per lookup: a Text Search to find the
 * place, then its first photo. Google does not allow its photos to be stored, so the answer is
 * remembered only until the tab is closed.
 */

const cache = new Map<string, Promise<PlacePic | null>>()
const STORE = 'gphoto:v1:'

interface GPlace {
  displayName?: { text?: string }
  googleMapsUri?: string
  photos?: { name: string; authorAttributions?: { displayName?: string }[] }[]
}

async function lookup(name: string, city: string): Promise<PlacePic | null> {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': GOOGLE_KEY, 'X-Goog-FieldMask': 'places.displayName,places.googleMapsUri,places.photos' },
    body: JSON.stringify({ textQuery: [name, city].filter(Boolean).join(', '), pageSize: 1 }),
  })
  if (!res.ok) throw new Error(`Google Places answered ${res.status}`)
  const place = ((await res.json())?.places as GPlace[] | undefined)?.[0]
  const photo = place?.photos?.[0]
  if (!place || !photo) return null
  return {
    url: `https://places.googleapis.com/v1/${photo.name}/media?maxWidthPx=400&maxHeightPx=400&key=${encodeURIComponent(GOOGLE_KEY)}`,
    page: place.googleMapsUri ?? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${city}`)}`,
    title: place.displayName?.text ?? name,
    source: 'Google Maps',
    credit: photo.authorAttributions?.[0]?.displayName,
  }
}

export function findGooglePhoto(name: string, city: string): Promise<PlacePic | null> {
  if (!GOOGLE_KEY || !name.trim()) return Promise.resolve(null)
  const key = `${name.trim().toLowerCase()}|${city.trim().toLowerCase()}`
  let hit = cache.get(key)
  if (!hit) {
    let saved: string | null = null
    try {
      saved = window.sessionStorage.getItem(STORE + key)
    } catch {
      /* private mode */
    }
    hit = saved
      ? Promise.resolve(JSON.parse(saved) as PlacePic | null)
      : lookup(name, city).then((pic) => {
          try {
            window.sessionStorage.setItem(STORE + key, JSON.stringify(pic))
          } catch {
            /* storage full or off */
          }
          return pic
        })
    cache.set(key, hit)
    hit.catch(() => cache.delete(key))
  }
  return hit
}
