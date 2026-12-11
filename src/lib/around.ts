import type { Moment, Settings, SpotKind } from './types'
import { NoSearch, askJson, searchedAnswer, type AiSource } from './ai'
import { searchSpots } from './geo'
import { countryCodeAt } from './places'
import { addDays, todayStr } from './util'

/**
 * "Around you today" on the dashboard: where you are today, whether it is a public holiday
 * there, and what is on nearby.
 *
 * - Where: the city of the trip you are on today, otherwise your home city, or (if you press the
 *   button) where the browser says you are.
 * - Holidays: Nager.Date, free with no key.
 * - Special things: fireworks, bonfires, markets, festivals, special dinners and the like are in
 *   no free database, so Gemini is asked to search Google for them (the assistant's key from
 *   Settings). A free Gemini key may not search, so there is a second route: Tavily, a web search
 *   with a free monthly allowance, finds the pages and the free Gemini model reads them. If neither
 *   is possible, what usually happens there at this time of year is shown, marked as unchecked.
 *   One look a day per place, kept in this browser. Only the town, the date and your three travel
 *   preferences are sent.
 * - Events: Ticketmaster's Discovery API (concerts, sports, theatre, family shows). It needs a
 *   free key, pasted in Settings and shared between the two of you like the assistant's key.
 *   Its coverage is North America, the UK and Ireland, much of Europe, Australia and New Zealand.
 */

const KEY = 'events:tm-key'
export const getEventsKey = () => {
  try {
    return window.localStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}
export const setEventsKey = (key: string) => {
  try {
    if (key.trim()) window.localStorage.setItem(KEY, key.trim())
    else window.localStorage.removeItem(KEY)
  } catch {
    /* storage off */
  }
}

const SEARCH_KEY = 'events:search-key'
export const getSearchKey = () => {
  try {
    return window.localStorage.getItem(SEARCH_KEY) ?? ''
  } catch {
    return ''
  }
}
export const setSearchKey = (key: string) => {
  try {
    if (key.trim()) window.localStorage.setItem(SEARCH_KEY, key.trim())
    else window.localStorage.removeItem(SEARCH_KEY)
  } catch {
    /* storage off */
  }
}

export interface Spot {
  name: string
  country: string
  lat: number
  lng: number
  /** Why this place: the trip you are on, home, or the browser's location. */
  from: 'trip' | 'home' | 'here'
  trip?: { id: string; title: string }
}

/** Where you are today, going by your trips and your home city. Null when neither says. */
export function whereToday(moments: Moment[], settings: Settings, today = todayStr()): Spot | null {
  const trip = moments.find((m) => m.kind === 'trip' && m.start_date <= today && today <= (m.end_date ?? m.start_date))
  if (trip) {
    // On a travel day you count as being in the city you arrive in.
    const city = [...trip.cities].reverse().find((c) => c.arrive <= today && today <= c.leave) ?? trip.cities[0]
    if (city) return { name: city.name, country: city.country, lat: city.lat, lng: city.lng, from: 'trip', trip: { id: trip.id, title: trip.title } }
    return { name: trip.place, country: trip.country, lat: trip.lat, lng: trip.lng, from: 'trip', trip: { id: trip.id, title: trip.title } }
  }
  if (settings.home_place && settings.home_lat != null && settings.home_lng != null) return { name: settings.home_place.split(',')[0], country: '', lat: settings.home_lat, lng: settings.home_lng, from: 'home' }
  return null
}

/** Where the browser says you are, with the nearest town's name. Asks for permission the first time. */
export function whereAmI(): Promise<Spot> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser cannot share its location.'))
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lng } = pos.coords
        let name = 'Where you are now'
        let country = ''
        try {
          const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=en&lat=${lat.toFixed(3)}&lon=${lng.toFixed(3)}`)
          const a = (await res.json())?.address ?? {}
          name = a.city || a.town || a.village || a.municipality || a.county || name
          country = a.country || ''
        } catch {
          /* the name is a nicety; the coordinates are enough */
        }
        resolve({ name, country, lat, lng, from: 'here' })
      },
      (err) => reject(new Error(err.code === err.PERMISSION_DENIED ? 'Location is switched off for this site. Allow it in the browser’s site settings to use this.' : 'The browser could not work out where you are.')),
      { maximumAge: 10 * 60 * 1000, timeout: 15000 },
    )
  })
}

export interface Holiday {
  date: string
  name: string
  /** Not observed everywhere in the country. */
  regional: boolean
}

/** Public holidays in the country around a point, today and for the next week. Empty when the service has none or cannot be reached. */
export async function holidaysNear(spot: Spot, today = todayStr()): Promise<{ country: string; list: Holiday[] }> {
  const cc = await countryCodeAt(spot.lat, spot.lng)
  if (!cc) return { country: '', list: [] }
  const until = addDays(today, 7)
  const years = [...new Set([today.slice(0, 4), until.slice(0, 4)])]
  const list: Holiday[] = []
  for (const year of years) {
    const cacheKey = `holidays:${cc}:${year}`
    let rows: { date?: string; name?: string; localName?: string; nationalHoliday?: boolean; global?: boolean; holidayTypes?: string[]; types?: string[] }[] | null = null
    try {
      rows = JSON.parse(window.sessionStorage.getItem(cacheKey) ?? 'null')
    } catch {
      rows = null
    }
    if (!rows) {
      // The current address first, then the older one, which answers in almost the same shape.
      for (const url of [`https://nagerholidays.com/api/v4/Holidays/${cc}/${year}`, `https://date.nager.at/api/v3/PublicHolidays/${year}/${cc}`]) {
        try {
          const res = await fetch(url)
          if (!res.ok) continue
          const data = await res.json()
          if (Array.isArray(data)) {
            rows = data
            break
          }
        } catch {
          /* try the next address */
        }
      }
      if (rows) {
        try {
          window.sessionStorage.setItem(cacheKey, JSON.stringify(rows))
        } catch {
          /* storage full or off */
        }
      }
    }
    for (const r of rows ?? []) {
      const types = r.holidayTypes ?? r.types ?? ['Public']
      if (!r.date || r.date < today || r.date > until || !types.includes('Public')) continue
      list.push({ date: r.date, name: r.name || r.localName || 'Public holiday', regional: (r.nationalHoliday ?? r.global ?? true) === false })
    }
  }
  let country = cc
  try {
    country = new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) ?? cc
  } catch {
    /* keep the code */
  }
  return { country, list: list.sort((a, b) => a.date.localeCompare(b.date)) }
}

export type EventKind = 'music' | 'sports' | 'arts' | 'family' | 'film' | 'other'
export const EVENT_KINDS: { value: EventKind; label: string; color: string }[] = [
  { value: 'music', label: 'Music', color: 'pink' },
  { value: 'sports', label: 'Sports', color: 'azure' },
  { value: 'arts', label: 'Arts and theatre', color: 'violet' },
  { value: 'family', label: 'Family', color: 'jade' },
  { value: 'film', label: 'Film', color: 'tangerine' },
  { value: 'other', label: 'Other', color: 'sun' },
]

export interface LocalEvent {
  id: string
  name: string
  url: string
  kind: EventKind
  genre: string
  time: string // HH:mm, or '' when no time is given
  venue: string
  km: number | null
}

export class EventsError extends Error {}

const kindOf = (segment: string, family: boolean): EventKind => {
  const s = segment.toLowerCase()
  if (family) return 'family'
  if (s.includes('music')) return 'music'
  if (s.includes('sport')) return 'sports'
  if (s.includes('art') || s.includes('theatre') || s.includes('theater')) return 'arts'
  if (s.includes('film')) return 'film'
  return 'other'
}

interface TmEvent {
  id?: string
  name?: string
  url?: string
  distance?: number
  dates?: { start?: { localDate?: string; localTime?: string; noSpecificTime?: boolean; timeTBA?: boolean }; status?: { code?: string } }
  classifications?: { segment?: { name?: string }; genre?: { name?: string }; family?: boolean }[]
  _embedded?: { venues?: { name?: string }[] }
}

/** What is on today within 30 km, from Ticketmaster, soonest first. */
export async function eventsNear(spot: Spot, key: string, today = todayStr()): Promise<LocalEvent[]> {
  // Ticketmaster filters by UTC time, so ask for a window wide enough to hold "today" in any
  // time zone and keep the events whose own local date is today.
  const from = `${addDays(today, -1)}T10:00:00Z`
  const to = `${addDays(today, 1)}T14:00:00Z`
  const url = `https://app.ticketmaster.com/discovery/v2/events.json?apikey=${encodeURIComponent(key)}&latlong=${spot.lat.toFixed(4)},${spot.lng.toFixed(4)}&radius=30&unit=km&startDateTime=${from}&endDateTime=${to}&sort=date,asc&size=100`
  let res: Response
  try {
    res = await fetch(url)
  } catch {
    throw new EventsError('Ticketmaster can’t be reached right now.')
  }
  if (res.status === 401) throw new EventsError('Ticketmaster did not accept the key. Check it in Settings.')
  if (res.status === 429) throw new EventsError('Today’s free allowance of event lookups is used up. It resets overnight.')
  if (!res.ok) throw new EventsError(`Ticketmaster answered with error ${res.status}.`)
  const rows: TmEvent[] = (await res.json())?._embedded?.events ?? []
  const seen = new Set<string>()
  const out: LocalEvent[] = []
  for (const e of rows) {
    const start = e.dates?.start
    if (!e.name || !e.url || start?.localDate !== today || e.dates?.status?.code === 'cancelled') continue
    const c = e.classifications?.[0]
    const time = start.noSpecificTime || start.timeTBA ? '' : (start.localTime ?? '').slice(0, 5)
    const dupe = `${e.name}|${time}|${e._embedded?.venues?.[0]?.name ?? ''}` // the same show is often listed once per ticket type
    if (seen.has(dupe)) continue
    seen.add(dupe)
    out.push({ id: e.id ?? dupe, name: e.name, url: e.url, kind: kindOf(c?.segment?.name ?? '', c?.family === true), genre: c?.genre?.name && c.genre.name !== 'Undefined' ? c.genre.name : '', time, venue: e._embedded?.venues?.[0]?.name ?? '', km: typeof e.distance === 'number' ? e.distance : null })
  }
  return out.sort((a, b) => (a.time || '99').localeCompare(b.time || '99'))
}

/** Checks a Ticketmaster key with the smallest possible request. */
export async function testEventsKey(key: string): Promise<void> {
  let res: Response
  try {
    res = await fetch(`https://app.ticketmaster.com/discovery/v2/events.json?apikey=${encodeURIComponent(key)}&size=1`)
  } catch {
    throw new EventsError('Ticketmaster can’t be reached from this device right now.')
  }
  if (res.status === 401) throw new EventsError('Ticketmaster did not accept that key. Copy the “Consumer Key” from your app on developer.ticketmaster.com.')
  if (!res.ok && res.status !== 429) throw new EventsError(`Ticketmaster answered with error ${res.status}.`)
}

export type SpecialKind = 'fireworks' | 'bonfire' | 'festival' | 'market' | 'lights' | 'parade' | 'food' | 'music' | 'sports' | 'culture' | 'family' | 'other'
export const SPECIAL_KINDS: Record<SpecialKind, { label: string; color: string; spot: SpotKind }> = {
  fireworks: { label: 'Fireworks', color: 'pink', spot: 'night' },
  bonfire: { label: 'Bonfire', color: 'tangerine', spot: 'night' },
  festival: { label: 'Festival', color: 'violet', spot: 'culture' },
  market: { label: 'Market', color: 'jade', spot: 'culture' },
  lights: { label: 'Lights', color: 'sun', spot: 'night' },
  parade: { label: 'Parade', color: 'azure', spot: 'culture' },
  food: { label: 'Food and drink', color: 'tangerine', spot: 'food' },
  music: { label: 'Music', color: 'pink', spot: 'night' },
  sports: { label: 'Sports', color: 'azure', spot: 'other' },
  culture: { label: 'Culture', color: 'violet', spot: 'culture' },
  family: { label: 'Family', color: 'jade', spot: 'other' },
  other: { label: 'Special', color: 'sun', spot: 'other' },
}

export interface Special {
  kind: SpecialKind
  name: string
  when: string
  where: string
  why: string
  /** The page Gemini found it on, when it said which. */
  source?: AiSource
  /** Where it is, once looked up on the map. `placed` is set once the look-up has been tried. */
  lat?: number
  lng?: number
  placed?: boolean
}

export interface SpecialDay {
  items: Special[]
  sources: AiSource[]
  /** Google's own "search suggestions" strip, which its terms ask to be shown beside a searched answer. */
  suggestions: string
  at: number
  /**
   * False when Google Search could not be used: the list is then what Gemini remembers as usual
   * for this place and time of year, NOT checked against today. `why` says why search was out.
   */
  checked?: boolean
  why?: string
  notInPlan?: boolean
  /** How a checked list was found: Gemini searching Google, or a Tavily web search read by Gemini. */
  via?: 'google' | 'web'
}

const clean = (t: string) => t.replace(/\*\*|__|`/g, '').replace(/\[\d+(?:,\s*\d+)*\]/g, '').trim()
/** A list marker at the start of a line ("- ", "* ", "3. ", "3) "), which must not eat a time like "21:00". */
const unlist = (line: string) => line.replace(/^\s*(?:[-*•]+|\d{1,2}[.)])\s+/, '')

/** Reads the "KIND | NAME | TIME | PLACE | WHY" lines out of the answer. */
export function readSpecials(text: string, sources: AiSource[], supports: { text: string; source: number }[]): Special[] {
  const out: Special[] = []
  const seen = new Set<string>()
  for (const raw of text.split('\n')) {
    const parts = unlist(raw).split('|').map(clean)
    if (parts.length < 4 || !parts[1] || /^kind$/i.test(parts[0]) || /^-+$/.test(parts[1])) continue
    const kind = (Object.keys(SPECIAL_KINDS) as SpecialKind[]).find((k) => parts[0].toLowerCase().includes(k)) ?? 'other'
    const name = parts[1].slice(0, 90)
    if (seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    const hit = supports.find((s) => raw.includes(s.text.trim().slice(0, 40)) || s.text.includes(name))
    const source = hit ? sources[hit.source] : undefined
    out.push({ kind, name, when: parts[2].slice(0, 40), where: parts[3].slice(0, 80), why: (parts[4] ?? '').slice(0, 160), ...(source?.url ? { source } : {}) })
  }
  return out.slice(0, 10)
}

/**
 * Without search, Gemini cannot know what is on today. It can still say what is USUALLY special in
 * a place around a date (a Christmas market that runs every December, an annual festival), which
 * is worth showing as long as it is labelled as unchecked.
 */
async function usualAround(place: string, day: string, likes: string): Promise<Special[]> {
  const data = await askJson(
    `You suggest things that are usually special in a place at a given time of year, from what you know, for a couple's private travel website. You cannot search, so you do not know what is actually on today: only include well-known recurring things (annual festivals, seasonal markets, holiday traditions, regular fireworks or bonfires, light shows, well-known seasonal dinners or food traditions) that normally take place around this date in this place. If you are not confident a thing recurs around this date, leave it out. An empty list is a fine answer.`,
    `Place: ${place}. Date: ${day}.${likes ? ` Their tastes, for ordering: ${likes}.` : ''}\nAnswer as JSON: {"items": [{"kind": one of fireworks, bonfire, festival, market, lights, parade, food, music, sports, culture, family, other; "name": string; "when": the usual season or dates, e.g. "Late November to 23 December"; "where": venue or area; "why": at most 15 words}]}, at most 8 items.`,
    { type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { kind: { type: 'STRING' }, name: { type: 'STRING' }, when: { type: 'STRING' }, where: { type: 'STRING' }, why: { type: 'STRING' } }, required: ['kind', 'name', 'when', 'where', 'why'] } } }, required: ['items'] },
  )
  const list = Array.isArray(data?.items) ? (data!.items as Record<string, unknown>[]) : []
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  return list
    .filter((i) => text(i?.name))
    .slice(0, 8)
    .map((i) => ({ kind: (Object.keys(SPECIAL_KINDS) as SpecialKind[]).find((k) => text(i.kind).toLowerCase().includes(k)) ?? 'other', name: text(i.name).slice(0, 90), when: text(i.when).slice(0, 50), where: text(i.where).slice(0, 80), why: text(i.why).slice(0, 160) }))
}

interface WebHit {
  title: string
  url: string
  content: string
}

export class SearchError extends Error {}

/** One Tavily web search. A basic search costs one of the 1,000 free credits a month. */
export async function webSearch(query: string, key: string, max = 6): Promise<WebHit[]> {
  let res: Response
  try {
    res = await fetch('https://api.tavily.com/search', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify({ query, search_depth: 'basic', max_results: max, include_answer: false }) })
  } catch {
    throw new SearchError('Tavily can’t be reached from this browser.')
  }
  if (res.status === 401 || res.status === 403) throw new SearchError('Tavily did not accept the key. Check it in Settings.')
  if (res.status === 429 || res.status === 432 || res.status === 433) throw new SearchError('This month’s free Tavily searches are used up.')
  if (!res.ok) throw new SearchError(`Tavily answered with error ${res.status}.`)
  const rows = ((await res.json())?.results ?? []) as { title?: string; url?: string; content?: string }[]
  return rows.filter((r) => r.url && r.title).map((r) => ({ title: String(r.title).slice(0, 120), url: String(r.url), content: String(r.content ?? '').replace(/\s+/g, ' ').slice(0, 700) }))
}

/** Tavily finds the pages; the free Gemini model reads them and picks out what is on today. */
async function fromTheWeb(place: string, day: string, likes: string, key: string): Promise<{ items: Special[]; sources: AiSource[] }> {
  const month = day.split(' ').slice(2).join(' ') // "December 2026"
  const found = await Promise.all([webSearch(`${place} events ${day}`, key), webSearch(`${place} ${month} what's on this week: festival, market, fireworks, lights, special dinner`, key)])
  const seen = new Set<string>()
  const hits = found.flat().filter((h) => !seen.has(h.url) && seen.add(h.url)).slice(0, 10)
  if (!hits.length) return { items: [], sources: [] }
  const data = await askJson(
    `You pick out special things happening on one particular day from web search results, for a couple's private travel website. Use only what the results say. Include a thing only if a result supports that it takes place on the given day or runs through it; when a result gives a date range, check the day falls inside it. Never add anything from your own knowledge. An empty list is a fine answer.`,
    `Place: ${place}. Day: ${day}.${likes ? ` Their tastes, for ordering the list: ${likes}.` : ''}

Look for anything out of the ordinary: fireworks, bonfires, festivals, seasonal and Christmas markets, light shows, parades, special or themed dinners and holiday brunches, concerts, sports games, one-off cultural or family events.

SEARCH RESULTS
${hits.map((h, i) => `[${i + 1}] ${h.title}\n${h.url}\n${h.content}`).join('\n\n')}

Answer as JSON: {"items": [{"kind": one of fireworks, bonfire, festival, market, lights, parade, food, music, sports, culture, family, other; "name": string; "when": the time or hours on that day, e.g. "19:30", "11:00 to 21:00", or "All day" if the result gives none; "where": venue or area; "why": at most 15 words; "source": the number of the result it comes from}]}, most special first, at most 10.`,
    { type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { kind: { type: 'STRING' }, name: { type: 'STRING' }, when: { type: 'STRING' }, where: { type: 'STRING' }, why: { type: 'STRING' }, source: { type: 'INTEGER' } }, required: ['kind', 'name', 'when', 'where', 'why', 'source'] } } }, required: ['items'] },
  )
  const list = Array.isArray(data?.items) ? (data!.items as Record<string, unknown>[]) : []
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const used = new Set<number>()
  const items: Special[] = list
    .filter((i) => text(i?.name))
    .slice(0, 10)
    .map((i) => {
      const n = Number(i.source) - 1
      const hit = hits[n]
      if (hit) used.add(n)
      return { kind: (Object.keys(SPECIAL_KINDS) as SpecialKind[]).find((k) => text(i.kind).toLowerCase().includes(k)) ?? 'other', name: text(i.name).slice(0, 90), when: text(i.when).slice(0, 40), where: text(i.where).slice(0, 80), why: text(i.why).slice(0, 160), ...(hit ? { source: { title: hit.title, url: hit.url } } : {}) }
    })
  return { items, sources: [...used].sort().map((n) => ({ title: new URL(hits[n].url).hostname.replace(/^www\./, ''), url: hits[n].url })) }
}

const cacheKey = (spot: Spot, today: string) => `around:special:${today}:${spot.lat.toFixed(1)},${spot.lng.toFixed(1)}`

/** What was already found today for this place, if anything. */
export function keptSpecials(spot: Spot, today = todayStr()): SpecialDay | null {
  try {
    return JSON.parse(window.localStorage.getItem(cacheKey(spot, today)) ?? 'null')
  } catch {
    return null
  }
}

/** Asks Gemini to search for what is special today near a place, and keeps the answer for the day. */
export async function findSpecials(spot: Spot, prefs: string[], searchKey = '', today = todayStr()): Promise<SpecialDay> {
  const day = new Date(`${today}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const place = `${spot.name}${spot.country ? `, ${spot.country}` : ''}`
  const likes = prefs.filter((p) => p.trim()).join('; ')
  const prompt = `Today is ${day}. Use Google Search to find special things happening TODAY in or near ${place} (within about 30 km) that a visiting couple could go to.

Look for anything out of the ordinary: fireworks, bonfires, festivals, seasonal and Christmas markets, light shows and illuminations, parades, special or themed dinners, tasting menus and holiday brunches, holiday services and concerts, live music, sports games, one-off cultural events, family events.
Only include things that take place today, ${day}, or that run through today. Prefer one-off and seasonal things over attractions that are there every day. Only include things you found on a web page; never invent one.${likes ? `\nThe couple's tastes, for ordering the list: ${likes}.` : ''}

Answer ONLY with one line per thing, most special first, at most 10 lines, no heading and no other text, in exactly this format:
KIND | NAME | TIME | PLACE | WHY IT IS SPECIAL
- KIND is one of: fireworks, bonfire, festival, market, lights, parade, food, music, sports, culture, family, other.
- TIME is like "19:30", "From 17:00", "11:00 to 22:00" or "All day".
- PLACE is the venue or area. WHY IT IS SPECIAL is at most 15 words.
If you find nothing for today, answer exactly: NONE`
  const keep = (found: SpecialDay) => {
    try {
      // One day's answer per place is kept; older days are cleared out.
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const k = window.localStorage.key(i)
        if (k?.startsWith('around:special:') && !k.startsWith(`around:special:${today}:`)) window.localStorage.removeItem(k)
      }
      window.localStorage.setItem(cacheKey(spot, today), JSON.stringify(found))
    } catch {
      /* storage full or off */
    }
    return found
  }

  let answer: Awaited<ReturnType<typeof searchedAnswer>> | null = null
  let why = ''
  let notInPlan = false
  // A key that could not search earlier today is not asked again, which would only waste a few seconds.
  const flag = `around:no-google:${today}`
  let skipGoogle = false
  try {
    skipGoogle = window.sessionStorage.getItem(flag) === '1'
  } catch {
    /* storage off */
  }
  if (!skipGoogle || !searchKey) {
    try {
      answer = await searchedAnswer(prompt)
    } catch (e) {
      if (!(e instanceof NoSearch)) throw e
      why = e.message
      notInPlan = e.notInPlan
      try {
        window.sessionStorage.setItem(flag, '1')
      } catch {
        /* storage off */
      }
    }
  }
  if (!answer) {
    // Second route: a Tavily web search, read by the free Gemini model.
    if (searchKey) {
      try {
        const web = await fromTheWeb(place, day, likes, searchKey)
        return keep({ items: web.items, sources: web.sources, suggestions: '', at: Date.now(), checked: true, via: 'web' })
      } catch (e) {
        if (!(e instanceof SearchError)) throw e
        why = e.message
      }
    }
    // Last resort: what is usual here at this time of year, clearly marked as unchecked.
    const usual = await usualAround(place, day, likes)
    return keep({ items: usual, sources: [], suggestions: '', at: Date.now(), checked: false, why, notInPlan })
  }
  const found: SpecialDay = { items: /^\s*NONE\s*$/i.test(answer.text) ? [] : readSpecials(answer.text, answer.sources, answer.supports), sources: answer.sources.filter((s) => s.url).slice(0, 8), suggestions: answer.suggestions, at: Date.now(), checked: true, via: 'google' }
  return keep(found)
}

/** Checks a Tavily key with one small search (one credit), which also proves the browser may call it. */
export async function testSearchKey(key: string): Promise<void> {
  await webSearch('events today', key, 1)
}

const pause = (ms: number) => new Promise((r) => window.setTimeout(r, ms))

/**
 * Finds each special thing on the map, one look-up at a time (the free map search asks for no
 * more than one a second), and keeps what it learns with the day's finds. `onStep` is called as
 * each one is placed; `alive` lets the caller stop it when the page moves on.
 */
export async function placeSpecials(day: SpecialDay, spot: Spot, today: string, onStep: (next: SpecialDay) => void, alive: () => boolean): Promise<void> {
  let current = day
  for (let i = 0; i < current.items.length; i++) {
    const item = current.items[i]
    if (item.placed) continue
    let hit: { lat: number; lng: number } | undefined
    for (const q of [item.where, item.name].filter((t) => t && t.length > 2)) {
      try {
        hit = (await searchSpots(q, spot))[0]
      } catch {
        return // the map search is out of reach: try again on a later visit
      }
      await pause(1200)
      if (hit || !alive()) break
    }
    if (!alive()) return
    current = { ...current, items: current.items.map((x, k) => (k === i ? { ...x, placed: true, ...(hit ? { lat: hit.lat, lng: hit.lng } : {}) } : x)) }
    try {
      window.localStorage.setItem(cacheKey(spot, today), JSON.stringify(current))
    } catch {
      /* storage full or off */
    }
    onStep(current)
  }
}

/** Made-up finds for the chat preview, which cannot search: placed around the spot so the map has something to show. */
export function sampleSpecials(spot: Spot): SpecialDay {
  const at = (dLat: number, dLng: number) => ({ lat: spot.lat + dLat, lng: spot.lng + dLng, placed: true })
  return {
    items: [
      { kind: 'market', name: 'Winter market in the old town', when: '11:00 to 21:00', where: 'Main square', why: 'Sample find: wooden stalls, hot drinks and a choir at six', ...at(0.0012, -0.0035) },
      { kind: 'fireworks', name: 'Fireworks over the river', when: '21:00', where: 'Old port', why: 'Sample find: ten minutes of fireworks, free to watch', ...at(0.0062, 0.0052) },
      { kind: 'food', name: 'Holiday tasting menu', when: 'From 18:00', where: 'A restaurant by the harbour', why: 'Sample find: five courses, tonight only, book ahead', ...at(0.0031, 0.0018) },
      { kind: 'lights', name: 'Night walk of lights', when: '17:00 to 22:00', where: 'City park', why: 'Sample find: light installations along the park paths', ...at(-0.0075, -0.0095) },
    ],
    sources: [],
    suggestions: '',
    at: Date.now(),
    checked: true,
  }
}
