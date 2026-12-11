import { haversineKm, loadAirports, type Airport } from './geo'
import { fold, loadCities } from './places'

/**
 * Finding an airport without knowing its three-letter code: by city ("Toronto"), by the
 * airport's own name ("Heathrow") or by code. Works offline from the built-in lists.
 */

export interface AirportHit {
  code: string
  name: string // the airport's name
  city: string // the city it was found through, or '' when matched by name or code
  km: number | null // distance from that city's centre
  lat: number
  lng: number
  large: boolean
}

/** Cities with several airports, where the nearest big one to the centre is not the usual one. */
const MAIN_AIRPORT: Record<string, string> = {
  toronto: 'YYZ', montreal: 'YUL', london: 'LHR', paris: 'CDG', 'new york': 'JFK', 'new york city': 'JFK', tokyo: 'HND', osaka: 'KIX', milan: 'MXP', rome: 'FCO',
  chicago: 'ORD', washington: 'IAD', 'sao paulo': 'GRU', 'buenos aires': 'EZE', seoul: 'ICN', shanghai: 'PVG', beijing: 'PEK', bangkok: 'BKK', istanbul: 'IST',
  moscow: 'SVO', berlin: 'BER', stockholm: 'ARN', houston: 'IAH', dallas: 'DFW', 'los angeles': 'LAX', 'san francisco': 'SFO', miami: 'MIA', 'kuala lumpur': 'KUL',
  'hong kong': 'HKG', seattle: 'SEA', kyoto: 'KIX', vancouver: 'YVR',
  jakarta: 'CGK', taipei: 'TPE', dubai: 'DXB', melbourne: 'MEL', belfast: 'BFS', glasgow: 'GLA', 'rio de janeiro': 'GIG', reykjavik: 'KEF', oslo: 'OSL', warsaw: 'WAW',
}

const REACH_KM = 80
/** Air bases are in the list for completeness but are never what a traveller is looking for. */
const MILITARY_RE = /\b(air base|naval|air force|afb|army|military|air station)\b/i

/** Airports within reach of a point: the city's usual one first, then major ones by distance, then the rest. */
function around(airports: Map<string, Airport>, city: { name: string; lat: number; lng: number }): { a: Airport; km: number }[] {
  const main = MAIN_AIRPORT[fold(city.name)]
  const list: { a: Airport; km: number }[] = []
  for (const a of airports.values()) {
    const km = haversineKm([a.lng, a.lat], [city.lng, city.lat])
    if (km <= REACH_KM || a.code === main) list.push({ a, km })
  }
  const rank = (x: { a: Airport; km: number }) => (x.a.code === main ? 0 : x.a.large ? 1 : 2)
  return list.sort((x, y) => rank(x) - rank(y) || x.km - y.km)
}

/** The airport most people mean when they name a city: "Toronto" is YYZ, not the island airport. */
export function mainAirport(airports: Map<string, Airport>, city: { name: string; lat: number; lng: number }): Airport | null {
  return around(airports, city)[0]?.a ?? null
}

/**
 * The airport to search flights from or to for a city, only when there is little doubt which one
 * it is: the city's usual airport where that is known, otherwise the one major airport close by.
 * With two major airports in reach, or only small ones, it answers null and the search is left
 * to the city's name: a wrong airport in a flight search is worse than none.
 */
export function sureAirport(airports: Map<string, Airport>, city: { name: string; lat: number; lng: number }): string | null {
  const main = MAIN_AIRPORT[fold(city.name)]
  if (main && airports.has(main)) return main
  const major = around(airports, city).filter((x) => x.a.large && x.km <= 45 && !MILITARY_RE.test(x.a.name))
  return major.length === 1 ? major[0].a.code : null
}

export async function searchAirports(typed: string, limit = 7): Promise<AirportHit[]> {
  const q = fold(typed)
  if (q.length < 2) return []
  const [airports, cities] = await Promise.all([loadAirports(), loadCities()])
  const out: AirportHit[] = []
  const add = (a: Airport, city: string, km: number | null) => {
    if (!out.some((h) => h.code === a.code)) out.push({ code: a.code, name: a.name, city, km, lat: a.lat, lng: a.lng, large: a.large })
  }

  // 1. A three-letter code typed exactly.
  const exact = q.length === 3 ? airports.get(q.toUpperCase()) : undefined
  if (exact) add(exact, '', null)

  // 2. Airports near the cities whose name starts with what was typed (the list is biggest city first).
  const named = [...cities.filter((c) => c.key === q), ...cities.filter((c) => c.key !== q && c.key.startsWith(q))].slice(0, 4)
  for (const city of named) for (const { a, km } of around(airports, city).filter((x) => !MILITARY_RE.test(x.a.name)).slice(0, 3)) add(a, city.name, Math.round(km))

  // 3. Airports whose own name contains it ("Heathrow", "Narita"), major ones first.
  const byName = [...airports.values()].filter((a) => fold(a.name).includes(q)).sort((x, y) => Number(y.large) - Number(x.large))
  for (const a of byName.slice(0, limit)) add(a, '', null)

  return out.slice(0, limit)
}

const NAME_NOISE = new Set(['international', 'intl', 'airport', 'aeroport', 'aeropuerto', 'flughafen', 'terminal', 'departure', 'arrival', 'departs', 'arrives', 'depart', 'arrive', 'from', 'to', 'at', 'the', 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec'])
const nameTokens = (text: string) => fold(text).split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !/^\d+$/.test(t) && !NAME_NOISE.has(t))

/**
 * The airport a line of text names in full, e.g. "Montréal-Pierre Elliott Trudeau International
 * Airport" or "Québec City Jean Lesage International Airport". An airport matches when every word
 * of its own name appears in the text; the longest name wins.
 */
export function airportNamedIn(airports: Map<string, Airport>, text: string): Airport | null {
  const words = new Set(nameTokens(text))
  if (!words.size) return null
  let best: Airport | null = null
  let score = 0
  for (const a of airports.values()) {
    const own = nameTokens(a.name)
    if (!own.length || !own.every((t) => words.has(t))) continue
    const s = own.length + (a.large ? 0.5 : 0)
    if (s > score) {
      best = a
      score = s
    }
  }
  return best
}
