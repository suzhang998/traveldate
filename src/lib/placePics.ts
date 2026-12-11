import { PEXELS_KEY } from './services'

/**
 * A real photo of a place, looked up by name. Used only when you have not picked one of your
 * own photos for the place. Three sources are tried in order:
 *   1. Wikipedia: the lead picture of the place's article (free, no key)
 *   2. Wikimedia Commons: a photo whose file name matches (free, no key)
 *   3. Pexels: stock photos, only when VITE_PEXELS_KEY is set (free key, 200 requests an hour)
 * Each picture links back to its page, where its author and licence are listed.
 */

export interface PlacePic {
  url: string // thumbnail image
  page: string // the page it comes from
  title: string
  source: 'Wikipedia' | 'Wikimedia Commons' | 'Pexels' | 'Google Maps'
  credit?: string // photographer, when the source names one
}


const memory = new Map<string, Promise<PlacePic | null>>()
const STORE = 'placepic:v2:'

const words = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4)

/** Guards against a search that lands on an unrelated article: the title must echo the place's name. */
function related(name: string, title: string): boolean {
  const a = words(name)
  const b = words(title)
  return a.some((x) => b.some((y) => x.startsWith(y) || y.startsWith(x)))
}

async function search(query: string, name: string): Promise<PlacePic | null> {
  const url =
    'https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=3&prop=pageimages%7Cinfo&piprop=thumbnail&pithumbsize=240&inprop=url&gsrsearch=' +
    encodeURIComponent(query)
  const res = await fetch(url)
  if (!res.ok) throw new Error('Wikipedia is not reachable')
  const pages = Object.values(((await res.json())?.query?.pages ?? {}) as Record<string, { title: string; index?: number; thumbnail?: { source: string }; fullurl?: string }>)
  pages.sort((x, y) => (x.index ?? 0) - (y.index ?? 0))
  const hit = pages.find((p) => p.thumbnail?.source && related(name, p.title))
  return hit ? { url: hit.thumbnail!.source, page: hit.fullurl ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(hit.title)}`, title: hit.title, source: 'Wikipedia' } : null
}

async function commons(name: string, city: string): Promise<PlacePic | null> {
  const url =
    'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=5&prop=imageinfo&iiprop=url%7Cmime&iiurlwidth=240&gsrsearch=' +
    encodeURIComponent(`${name} ${city} filetype:bitmap`)
  const res = await fetch(url)
  if (!res.ok) return null
  type Page = { title: string; index?: number; imageinfo?: { thumburl?: string; descriptionurl?: string; mime?: string }[] }
  const pages = Object.values(((await res.json())?.query?.pages ?? {}) as Record<string, Page>)
  pages.sort((x, y) => (x.index ?? 0) - (y.index ?? 0))
  const hit = pages.find((p) => p.imageinfo?.[0]?.thumburl && /jpeg|png|webp/.test(p.imageinfo[0].mime ?? '') && related(name, p.title))
  const info = hit?.imageinfo?.[0]
  return hit && info ? { url: info.thumburl!, page: info.descriptionurl ?? 'https://commons.wikimedia.org', title: hit.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, ''), source: 'Wikimedia Commons' } : null
}

async function pexels(name: string, city: string): Promise<PlacePic | null> {
  if (!PEXELS_KEY) return null
  const res = await fetch(`https://api.pexels.com/v1/search?per_page=1&orientation=square&query=${encodeURIComponent(`${name} ${city}`)}`, { headers: { Authorization: PEXELS_KEY } })
  if (!res.ok) return null
  const photo = (await res.json())?.photos?.[0] as { url: string; alt?: string; photographer?: string; src?: { small?: string; medium?: string } } | undefined
  const src = photo?.src?.small ?? photo?.src?.medium
  return photo && src ? { url: src, page: photo.url, title: photo.alt || name, source: 'Pexels', credit: photo.photographer } : null
}

/** The later sources are extras: if one of them is down, the place simply keeps its plain tile. */
const quiet = (p: Promise<PlacePic | null>) => p.catch(() => null)

/** Looks a place up once and remembers the answer (in this browser) so the list does not ask again. */
export function findPlacePic(name: string, city: string): Promise<PlacePic | null> {
  const key = `${name.trim().toLowerCase()}|${city.trim().toLowerCase()}`
  let hit = memory.get(key)
  if (hit) return hit
  try {
    const saved = window.localStorage.getItem(STORE + key)
    if (saved) {
      hit = Promise.resolve(saved === 'none' ? null : (JSON.parse(saved) as PlacePic))
      memory.set(key, hit)
      return hit
    }
  } catch {
    /* storage unavailable: carry on without it */
  }
  hit = search(`${name} ${city}`, name)
    .then((pic) => pic ?? search(name, name))
    .then((pic) => pic ?? quiet(commons(name, city)))
    .then((pic) => pic ?? quiet(pexels(name, city)))
    .then((pic) => {
      try {
        window.localStorage.setItem(STORE + key, pic ? JSON.stringify(pic) : 'none')
      } catch {
        /* ignore */
      }
      return pic
    })
  memory.set(key, hit)
  hit.catch(() => memory.delete(key)) // offline now: try again next time
  return hit
}
