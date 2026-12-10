import type { CityStop, Flight, Mode, Moment, SpotKind, Stay, Transport } from './types'
import { cityIndex, fold, searchCitiesOnline, type CityHit } from './places'
import { findDates, findTimes, parseTicket, readPdfLines, type TicketFlight } from './ticket'
import { findAirport, haversineKm, loadAirports } from './geo'
import { addDays, daysBetween, fmtShort, nowIso, todayStr, uid } from './util'

/**
 * Turns a day-by-day itinerary PDF into a draft plan.
 *
 * Itineraries have no standard layout, so this is pattern matching. Two layouts are understood:
 *   - the city in each day's heading ("Day 3 - Kyoto", "14 May 2027 - Florence");
 *   - a heading per city ("Quebec") with dated days under it ("DEC 23 Wednesday").
 * Cities come from the built-in list (and the online search for small towns). The lines under a
 * day are filed as places to visit, a place to stay, or transport; lines such as
 * "Train on Dec 27: Quebec to Montreal (10:00 am to 1:30 pm)" become the journeys between cities. The result is saved as a trip straight away,
 * and everything in it can be edited on the trip's page afterwards.
 */

export interface DraftRide {
  mode: Mode
  depart: string
  arrive: string
  note: string
}

export interface DraftSpot {
  name: string
  kind: SpotKind
  note: string
}

export interface DraftCity extends CityHit {
  arrive: string
  leave: string
  rides: DraftRide[]
  spots: DraftSpot[]
  stay: string
  stayNote: string
}

export interface DraftPlan {
  title: string
  start: string
  end: string
  cities: DraftCity[]
  flights: TicketFlight[]
  /** True when the PDF had no dates at all, so the trip was dated from today as a placeholder. */
  undated: boolean
  /** Headings that looked like places but could not be found on the map. */
  unplaced: string[]
  /** Lines that came before the first dated day, so they belong to no city of the trip. */
  skipped: string[]
  /** Airports chosen from a city name because the PDF gave no airport code, e.g. "YQB for Québec". */
  guessedAirports: string[]
}

const DAY_RE = /^\s*day\s*(\d{1,2})\b[\s:.–—-]*/i
const BULLET_RE = /^\s*(?:[•·▪◦●■*–—-]|\d{1,2}[.)])\s+/
const TIME_OF_DAY_RE = /^\s*(?:early |late )?(?:morning|afternoon|evening|night|sunrise|sunset|optional)\s*:?\s+/i
const VERB_RE = /^\s*(?:visit(?:ing)?|see|explore|tour(?: of)?|walk(?: around| through| to)?|hike(?: to)?|stroll(?: through| around)?|lunch at|dinner at|breakfast at|drinks at)\s+/i
const HOTEL_LABEL_RE = /^\s*(?:(?:hotel|accommodation|lodging|stay|sleep|overnight)\s*[:–—-]\s*|(?:stay(?:ing)? at|sleep(?:ing)? at|overnight (?:at|in)|check[\s-]?in at|accommodation at)\s+)(.+)$/i
const DAY_TRIP_RE = /\b(?:day[\s-]?trip|excursion|side trip)\b(?:\s+(?:to|from \S+ to))?\s*/i
const TAIL_RE = /\s(?:for|at|before|after)\s(?:lunch|dinner|breakfast|brunch|drinks|coffee|sunset|sunrise|dusk|dawn|night)\b/i
const HOTEL_WORD_RE = /\b(hotel|ryokan|hostel|guest\s?house|inn|resort|lodge|b&b|airbnb|apartment|villa|riad|cabins?)\b/i
const PICT_RE = /^(?:[\p{Extended_Pictographic}\u200d\ufe0f\u20e3]\s*)+/u
const TODO_RE = /^(?:pick up|drop off|find |free time|return |shopping and|pack |buy |book |baggage|luggage|bag drop)/i
const KEY_RE = /^(?:requested\s+)?check[\s-]?(?:in|out)\b/i
const TIME_ONLY_RE = /^\d{1,2}[:.]\d{2}\s*(?:[ap]\.?m\.?)?$/i
const JOURNEY_RE = /\b(flight|fly|flying|train|rail|bus|coach|shuttle|ferry|boat|drive|driving)\b/i
const SPOT_LIMIT = 30
/** What a leading emoji says about the kind of place. Anything else falls back to the words. */
const ICON_KINDS: [string, SpotKind][] = [
  ['🍽🍴🍳🥯🍲🍜🍣🍕🍔🥐☕🍰🍦🥘🍱', 'food'],
  ['🍸🍹🍺🍻🍾🥂🍷🎶🎤', 'night'],
  ['🎨🖼🏛⛪🕌🛕📚🎭🎬📖', 'culture'],
  ['⛰🏔🌊♨🐕🌲🏞🏖🌋❄🎿🥾🚣', 'nature'],
  ['🛍🛒💌📓🧥👢🎁👗', 'other'],
  ['🎄🎅🏰📸🏙🎡🎢', 'sight'],
]
const STAY_ICONS = '🏠🏨🏡🛏🛌🏩'
/** Cities with several airports, where the nearest one to the centre is not the usual one. */
const MAIN_AIRPORT: Record<string, string> = {
  toronto: 'YYZ', montreal: 'YUL', london: 'LHR', paris: 'CDG', 'new york': 'JFK', 'new york city': 'JFK', tokyo: 'HND', osaka: 'KIX', milan: 'MXP', rome: 'FCO',
  chicago: 'ORD', washington: 'IAD', 'sao paulo': 'GRU', 'buenos aires': 'EZE', seoul: 'ICN', shanghai: 'PVG', beijing: 'PEK', bangkok: 'BKK', istanbul: 'IST',
  moscow: 'SVO', berlin: 'BER', stockholm: 'ARN', houston: 'IAH', dallas: 'DFW', 'los angeles': 'LAX', 'san francisco': 'SFO', miami: 'MIA', 'kuala lumpur': 'KUL',
  jakarta: 'CGK', taipei: 'TPE', dubai: 'DXB', melbourne: 'MEL', belfast: 'BFS', glasgow: 'GLA', 'rio de janeiro': 'GIG', reykjavik: 'KEF', oslo: 'OSL', warsaw: 'WAW',
}
const FLIGHT_RE = /\b(flight|fly|flying|airport|boarding)\b/i
const MODES: [RegExp, Mode][] = [
  [/\b(shinkansen|bullet train|train|rail|railway|tgv|eurostar|express)\b/i, 'train'],
  [/\b(bus|coach|shuttle)\b/i, 'bus'],
  [/\b(ferry|boat|catamaran|hydrofoil)\b/i, 'ferry'],
  [/\b(drive|driving|rental car|hire car|car hire|road trip|taxi|transfer by car)\b/i, 'car'],
  [/\b(metro|subway|tram|underground)\b/i, 'metro'],
]
// Words that are also city names but, in an itinerary heading, almost never mean the city.
const NOT_CITIES = new Set(['march', 'may', 'sun', 'mon', 'day', 'bar', 'of', 'same', 'deal', 'hotel', 'bath', 'reading', 'mobile', 'male', 'sale', 'man', 'best', 'early', 'free', 'home', 'union', 'university', 'central', 'victoria', 'santa', 'san', 'bus', 'york'])

function kindOf(name: string, note: string): SpotKind {
  const byName = guessKind(name)
  return byName !== 'sight' || /^(?:then|and)\b/i.test(note) ? byName : guessKind(note)
}

function guessKind(text: string): SpotKind {
  if (/\b(museums?|gallery|temple|shrine|cathedral|basilica|church|palace|castle|theatre|theater|exhibition|mosque|pagoda)\b/i.test(text)) return 'culture'
  if (/\b(market|restaurant|lunch|dinner|breakfast|café|cafe|food|sushi|ramen|tapas|bakery|tasting|winery)\b/i.test(text)) return 'food'
  if (/\b(park|garden|mountain|mount|lake|hike|trail|beach|waterfall|glacier|forest|island|canyon|hot spring|onsen|falls)\b/i.test(text)) return 'nature'
  if (/\b(bar|pub|club|night|cocktail|izakaya|live music)\b/i.test(text)) return 'night'
  return 'sight'
}

/** Dates in a line. A colon straight after a month name ("14 March: Lisbon") would otherwise hide the date. */
const datesIn = (text: string, near: string) => findDates(text.replace(/([A-Za-z]):/g, '$1 '), near)

interface Piece {
  raw: string
  bullet: boolean
  icon: string
  text: string
}

/** Splits a line into its bullet, its leading emoji and the words after them. */
function piece(raw: string): Piece {
  let text = raw.trim()
  const bullet = BULLET_RE.test(text)
  text = text.replace(BULLET_RE, '')
  const icon = (text.match(PICT_RE)?.[0] ?? '').replace(/[\s️]/g, '')
  return { raw: raw.trim(), bullet, icon, text: text.replace(PICT_RE, '').trim() }
}

const hasIcon = (p: Piece, set: string) => [...p.icon].some((ch) => set.includes(ch))

type Block = { type: 'day'; date: string; heading: string; lines: string[] } | { type: 'section'; city: CityHit; lines: string[] }

interface Journey {
  date: string
  mode: Mode | 'flight'
  from: CityHit
  to: CityHit
  times: string[]
  raw: string
}

/** Years and months in a file name ("... Dec 2026 - Jan 2027.pdf") tell which year a plan without years means. */
function hintFromName(name: string): string {
  const m = name.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s_.,-]*((?:19|20)\d{2})/i)
  if (m) return `${m[2]}-${String(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[1].toLowerCase()) + 1).padStart(2, '0')}-15`
  const y = name.match(/(?<!\d)((?:19|20)\d{2})(?!\d)/)
  return y ? `${y[1]}-07-01` : ''
}

/** A readable trip title from a file name, when the name is descriptive enough to be one. */
function titleFromName(name: string): string {
  const base = name.replace(/\.pdf$/i, '').replace(/_{2,}/g, ', ').replace(/_/g, ' ').replace(/\s+/g, ' ').replace(/(?:,\s*)+$/, '').trim()
  return base.split(' ').length >= 3 && base.length <= 90 ? base : ''
}

export async function parsePlan(lines: string[], names: { a: string; b: string }, fileName = ''): Promise<DraftPlan> {
  const today = todayStr()
  const { byName, toHit, maxWords } = await cityIndex()
  const all = lines.join('\n')

  // Which year a date without one means: the file name if it says, otherwise the most recent time
  // those dates came round (the site is mostly a record of trips already taken). Later dates in the
  // plan are then read relative to its first date, so a trip can run over New Year.
  // Dates are read line by line: across a line break, "... Dec 23" followed by "DEC 23 Wednesday" would
  // otherwise read as "23 Dec '23".
  const everyDate = (near: string) => lines.flatMap((l) => datesIn(l, near).map((d) => d.date))
  const firstRead = everyDate(hintFromName(fileName) || addDays(today, -120))[0] ?? ''
  const allDates = firstRead ? everyDate(firstRead).sort() : []
  const firstDate = allDates[0] ?? ''

  /** City names in a piece of text, in reading order. Capitalised words only, longest name first. */
  const citiesIn = (text: string, near: CityHit | null): CityHit[] => {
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
        const pick = near ? [...rows].sort((a, b) => haversineKm([a.lng, a.lat], [near.lng, near.lat]) - haversineKm([b.lng, b.lat], [near.lng, near.lat]))[0] : rows[0]
        const far = near && haversineKm([pick.lng, pick.lat], [near.lng, near.lat]) > 4500 && rows.length > 1
        out.push(toHit(far ? rows[0] : pick))
        i += n - 1
        break
      }
    }
    return out
  }

  // 1. Label every line: a day heading, a journey between two cities, a possible city heading, or content.
  const pieces = lines.map(piece).filter((p) => p.raw)
  const labels = pieces.map((p): { kind: 'day' | 'journey' | 'header' | 'line'; date?: string; heading?: string; cities?: CityHit[] } => {
    const dayNo = p.text.match(DAY_RE)
    const dated = datesIn(p.text.slice(0, 40), firstDate || today)[0]
    // A day heading either starts with its date, or is "Day 3" with the date just after.
    if (dayNo || (dated && !p.bullet && (dated.at <= 6 || (dayNo != null && dated.at <= 26)))) {
      return { kind: 'day', date: dated && (dated.at <= 6 || dayNo) && dated.at <= 26 ? dated.date : '', heading: p.text.replace(DAY_RE, '') }
    }
    if (JOURNEY_RE.test(p.text) && /\sto\s/i.test(p.text)) {
      const found = citiesIn(p.text.replace(/\([^)]*\)/g, ' '), null)
      if (found.length >= 2 && fold(found[0].name) !== fold(found[1].name)) return { kind: 'journey', cities: found }
    }
    const key = fold(p.text.replace(/[.’']/g, ''))
    if (!p.bullet && p.text.split(/\s+/).length <= 3 && byName.has(key) && !NOT_CITIES.has(key)) return { kind: 'header' }
    return { kind: 'line' }
  })
  // A city name on its own line is a city heading only if dated days follow before the next such line.
  labels.forEach((l, i) => {
    if (l.kind !== 'header') return
    const next = labels.findIndex((x, j) => j > i && (x.kind === 'day' || x.kind === 'header'))
    if (next < 0 || labels[next].kind !== 'day') l.kind = 'line'
  })

  // 2. Group into blocks, pulling the journeys out.
  const blocks: Block[] = []
  const journeys: Journey[] = []
  const before: Piece[] = [] // content ahead of the first day or city heading
  let title = ''
  let lastCity: CityHit | null = null
  let lastDate = ''
  pieces.forEach((p, i) => {
    const l = labels[i]
    if (l.kind === 'day') {
      const prev = [...blocks].reverse().find((b) => b.type === 'day') as Extract<Block, { type: 'day' }> | undefined
      const dayNo = p.text.match(DAY_RE)
      let date = l.date ?? ''
      if (!date && dayNo && firstDate) date = addDays(firstDate, Number(dayNo[1]) - 1)
      if (!date) date = prev ? addDays(prev.date, 1) : firstDate || today
      lastDate = date
      blocks.push({ type: 'day', date, heading: l.heading ?? '', lines: [] })
    } else if (l.kind === 'journey') {
      const [from, to] = l.cities!
      const mode: Mode | 'flight' = FLIGHT_RE.test(p.text) ? 'flight' : (MODES.find(([re]) => re.test(p.text))?.[1] ?? 'train')
      journeys.push({ date: datesIn(p.text, firstDate || today)[0]?.date ?? lastDate, mode, from, to, times: findTimes(p.text), raw: p.text })
    } else if (l.kind === 'header') {
      const rows = byName.get(fold(p.text.replace(/[.’']/g, '')))!
      const near: CityHit | null = lastCity
      const row = near ? [...rows].sort((a, b) => haversineKm([a.lng, a.lat], [near.lng, near.lat]) - haversineKm([b.lng, b.lat], [near.lng, near.lat]))[0] : rows[0]
      lastCity = toHit(near && haversineKm([row.lng, row.lat], [near.lng, near.lat]) > 4500 ? rows[0] : row)
      blocks.push({ type: 'section', city: lastCity, lines: [] })
    } else if (blocks.length) {
      blocks[blocks.length - 1].lines.push(p.raw)
    } else {
      before.push(p)
      if (!title && !p.icon && !p.bullet && p.text.length >= 4 && p.text.length <= 70 && !findDates(p.text, today).length) title = p.text
    }
  })
  title = titleFromName(fileName) || title
  const skipped = before.filter((p) => p.text !== title && (p.icon || p.bullet) && p.text.length <= 60 && !TODO_RE.test(p.text)).map((p) => p.text)
  const days = blocks.filter((b): b is Extract<Block, { type: 'day' }> => b.type === 'day')

  // No day headings at all: treat the whole document as one block per city mentioned.
  if (!days.length) {
    const found = citiesIn(all, null).filter((c, i, list) => list.findIndex((x) => x.name === c.name) === i).slice(0, 8)
    const start = firstDate || today
    const span = allDates.length > 1 ? Math.max(found.length, daysBetween(start, allDates[allDates.length - 1])) : found.length * 2
    const each = Math.max(1, Math.floor(span / Math.max(1, found.length)))
    const last = addDays(start, Math.max(span, each * found.length))
    return {
      title: title || (found[0] ? `Trip to ${found[0].name}` : 'New trip'),
      start,
      end: last,
      cities: found.map((c, i) => ({ ...c, arrive: addDays(start, i * each), leave: i === found.length - 1 ? last : addDays(start, (i + 1) * each), rides: [], spots: [], stay: '', stayNote: '' })),
      flights: await parseTicket(lines, names, start).catch(() => []),
      undated: !allDates.length,
      unplaced: [],
      skipped: [],
      guessedAirports: [],
    }
  }

  /** Files the lines under a day (or under a city heading, when `date` is empty) into the city. */
  const file = (city: DraftCity, fileLines: string[], date: string, old: boolean) => {
    let last: DraftSpot | null = null
    let lastDated = false
    const stamp = (spot: DraftSpot) => {
      if (date && allDates.length) spot.note = [fmtShort(date), spot.note].filter(Boolean).join(' · ') // no day stamp when the PDF had no dates
    }
    for (const raw of fileLines) {
      const p = piece(raw)
      if (!p.text) continue

      // Where you slept, and the check-in line that goes with it.
      const hotel = p.text.match(HOTEL_LABEL_RE)
      if (hasIcon(p, STAY_ICONS) || hotel || (old && HOTEL_WORD_RE.test(p.text) && p.text.length <= 70 && !p.bullet)) {
        if (!city.stay) {
          const full = hotel ? hotel[1] : p.text
          city.stay = full.replace(/\s*(?:[(,;]|\s[–—-]\s).*$/, '').replace(/[.:]$/, '').trim().slice(0, 60)
          if (full.length > city.stay.length + 2) city.stayNote = full.slice(0, 200)
        }
        last = null
        continue
      }
      if (hasIcon(p, '🔑') || KEY_RE.test(p.text)) {
        if (city.stay) city.stayNote = [city.stayNote, p.text].filter(Boolean).join(' · ').slice(0, 300)
        continue
      }

      // Lines that belong to the place just above them: a time, "DINNER · BOOKED", a meeting point.
      if (TIME_ONLY_RE.test(p.text) || (/\bbooked\b/i.test(p.text) && p.text === p.text.toUpperCase()) || hasIcon(p, '📍🔗')) {
        if (last && !hasIcon(p, '🔗')) {
          const extra = /\bbooked\b/i.test(p.text) && !hasIcon(p, '📍')
            ? p.text.split(/[·|]/)[0].trim().toLowerCase().replace(/^\p{Ll}/u, (c) => c.toUpperCase()) + ', booked'
            : p.text
          if (!lastDated) {
            stamp(last)
            lastDated = true
          }
          last.note = [last.note, extra].filter(Boolean).join(' · ').slice(0, 240)
        }
        continue
      }

      if (hasIcon(p, '🧳⏰') || TODO_RE.test(p.text)) continue
      if (FLIGHT_RE.test(p.text) && old) continue
      if (city.rides.some((r) => r.note === p.text.slice(0, 160))) continue

      const body = p.text.replace(TIME_OF_DAY_RE, '')
      const verb = VERB_RE.test(body)
      if (!p.bullet && !verb && !p.icon) continue
      let text = body.replace(VERB_RE, '').trim()
      if (MODES.some(([re]) => re.test(text)) && /\b(to|from)\b/i.test(text) && !p.icon) continue // a journey, not a place
      // "Half-Day Trip: Montmorency Falls" is about the falls, not the words before the colon.
      let lead = ''
      const tour = text.match(/^([^:]{3,30}\b(?:trip|tour|excursion|visit))\s*:\s*(.+)$/i)
      if (tour) {
        lead = tour[1]
        text = tour[2]
      }
      const marks = [text.search(/\s[–—-]\s|\s?[:(;]|,\s/), text.search(TAIL_RE)].filter((n) => n > 2)
      const cut = marks.length ? Math.min(...marks) : -1
      const name = (cut > 2 ? text.slice(0, cut) : text).replace(/^the\s+/i, '').trim()
      const tail = cut > 2 ? text.slice(cut).replace(/^[\s–—:(;,-]+/, '').replace(/[.)]+$/, '').trim() : ''
      const note = [lead, tail.replace(/^\p{Ll}/u, (c) => c.toUpperCase())].filter(Boolean).join(' · ')
      if (name.length < 3 || name.length > 60 || city.spots.length >= SPOT_LIMIT) continue
      if (city.spots.some((s) => fold(s.name) === fold(name))) {
        last = null
        continue
      }
      const kind = ICON_KINDS.find(([set]) => hasIcon(p, set))?.[1] ?? kindOf(name, note)
      last = { name: verb && !/\p{Lu}/u.test(name) ? name.replace(/^\p{Ll}/u, (c) => c.toUpperCase()) : name, kind, note: note.slice(0, 200) }
      // A bulleted line under a day happened that day. An unbulleted one is dated only once a
      // time or booking follows it; otherwise it is a "sometime in this city" list.
      lastDated = p.bullet || old
      if (lastDated) stamp(last)
      city.spots.push(last)
    }
  }

  // 3. Walk the blocks: a city heading starts a city at its first dated day; without city headings,
  //    the city is the last one named in each day's heading.
  const unplaced: string[] = []
  const cities: DraftCity[] = []
  const flights: TicketFlight[] = []
  let current: DraftCity | null = null
  let section: { city: CityHit; lines: string[]; used: boolean } | null = null
  const sectioned = blocks.some((b) => b.type === 'section')
  for (const block of blocks) {
    if (block.type === 'section') {
      section = { city: block.city, lines: block.lines, used: false }
      continue
    }
    const day = block
    const heading = day.heading.replace(/\([^)]*\)/g, ' ')

    // Flights written with airport codes are read day by day, so each gets the date it is written under.
    const flightLines = [day.heading, ...day.lines].filter((l) => FLIGHT_RE.test(l))
    if (flightLines.length) {
      for (const f of await parseTicket(flightLines, names, day.date).catch(() => [])) {
        if (f.from.length !== 3 || f.to.length !== 3 || flights.some((x) => x.from === f.from && x.to === f.to && x.number === f.number)) continue
        const own = flightLines.find((l) => f.number && l.replace(/\s/g, '').includes(f.number.replace(/\s/g, ''))) ?? flightLines.join(' ')
        flights.push({ ...f, depart: `${day.date}T${f.depart.slice(11) || findTimes(own)[0] || '09:00'}`, arrive: '' })
      }
    }

    if (sectioned) {
      if (!section) {
        skipped.push(...day.lines.map((l) => piece(l).text).filter((t) => t.length >= 3 && t.length <= 60).slice(0, 6))
        continue
      }
      if (!section.used) {
        if (current) current.leave = day.date
        current = { ...section.city, arrive: day.date, leave: day.date, rides: [], spots: [], stay: '', stayNote: '' }
        cities.push(current)
        section.used = true
        file(current, section.lines, '', false)
      }
      current!.leave = day.date
      file(current!, day.lines, day.date, false)
      continue
    }

    // A day trip leaves the bags where they are: it becomes a place to visit, not a new city.
    if (current && DAY_TRIP_RE.test(heading)) {
      const to = heading.replace(/^.*?\b(?:day[\s-]?trip|excursion|side trip)\b(?:\s+(?:to|from \S+ to))?\s*/i, '').replace(/\s*[–—:,;-]\s.*$/, '').trim()
      if (to.length >= 3 && to.length <= 50 && current.spots.length < SPOT_LIMIT) current.spots.push({ name: to, kind: 'sight', note: allDates.length ? `${fmtShort(day.date)} · Day trip` : 'Day trip' })
      current.leave = day.date
      for (const line of day.lines) {
        if (!BULLET_RE.test(line) || current.spots.length >= SPOT_LIMIT) continue
        const text = line.replace(BULLET_RE, '').trim()
        if (text.length >= 3 && text.length <= 60 && !current.spots.some((s) => fold(s.name) === fold(text))) current.spots.push({ name: text, kind: guessKind(text), note: [allDates.length ? fmtShort(day.date) : '', to ? `On the day trip to ${to}` : ''].filter(Boolean).join(' · ') })
      }
      continue
    }

    let lost = false
    let found: CityHit[] = citiesIn(heading, current)
    if (!found.length) {
      // Not in the built-in list: try the heading's leading name online (small towns, villages).
      const guess = heading
        .replace(/^(?:arrive(?: in| at)?|arrival(?: in)?|depart(?: for)?|travel to|transfer to|fly to|drive to|train to|free day in|day trip to|explore|return to|back to)\s+/i, '')
        .split(/\s+(?:to|and)\s+|[:–—,;|/-]/)
        .map((s) => s.trim())
        .filter((s) => /^\p{Lu}/u.test(s) && s.split(' ').length <= 4)
        .pop()
      if (guess && guess.length >= 3 && !datesIn(guess, today).length) {
        try {
          const online = await searchCitiesOnline(guess)
          const near: CityHit | null = current
          const best = near ? online.find((h) => haversineKm([h.lng, h.lat], [near.lng, near.lat]) < 2500) : online[0]
          if (best) found = [best]
          else lost = true
        } catch {
          lost = true
        }
        if (lost) unplaced.push(guess)
      }
    }
    const here = found[found.length - 1]
    if (here && (!current || fold(here.name) !== fold(current.name))) {
      if (current) current.leave = day.date
      current = { ...here, arrive: day.date, leave: day.date, rides: [], spots: [], stay: '', stayNote: '' }
      cities.push(current)
      // The heading or the lines under it often say how you get there.
      const travel = [day.heading, ...day.lines].find((l) => MODES.some(([re]) => re.test(l)) && !FLIGHT_RE.test(l))
      if (travel && cities.length > 1) {
        const mode = MODES.find(([re]) => re.test(travel))![1]
        const times = findTimes(travel)
        current.rides.push({ mode, depart: times[0] ? `${day.date}T${times[0]}` : '', arrive: times[1] ? `${day.date}T${times[1]}` : '', note: travel.replace(BULLET_RE, '').slice(0, 160) })
      }
    }
    if (!current) continue
    current.leave = day.date
    if (lost) continue // this day's lines belong to a place that could not be found, so they are not filed under another city
    file(current, day.lines, day.date, true)
  }

  const start = cities[0]?.arrive ?? days[0].date
  const lastDay = days[days.length - 1].date
  const end = allDates.length && allDates[allDates.length - 1] > lastDay && daysBetween(lastDay, allDates[allDates.length - 1]) <= 2 ? allDates[allDates.length - 1] : lastDay
  if (cities.length) cities[cities.length - 1].leave = end

  // 4. Journeys written as "<mode> ... A to B": flights join the trip's flights, the rest become the
  //    way into the city they arrive at.
  const guessedAirports: string[] = []
  const airports = journeys.some((j) => j.mode === 'flight') ? await loadAirports() : null
  const airportFor = (city: CityHit): string => {
    const main = MAIN_AIRPORT[fold(city.name)]
    if (main && airports!.has(main)) return main
    let best = ''
    let bestKm = 70
    for (const a of airports!.values()) {
      const km = haversineKm([a.lng, a.lat], [city.lng, city.lat])
      if (km < bestKm) {
        best = a.code
        bestKm = km
      }
    }
    return best
  }
  for (const j of journeys) {
    const date = j.date || start
    const depart = j.times[0] ? `${date}T${j.times[0]}` : ''
    const arrive = j.times[1] ? `${j.times[0] && j.times[1] < j.times[0] ? addDays(date, 1) : date}T${j.times[1]}` : ''
    if (j.mode === 'flight') {
      const coded = (await parseTicket([j.raw], names, date).catch(() => [])).find((f) => f.from.length === 3 && f.to.length === 3)
      const from = coded?.from ?? airportFor(j.from)
      const to = coded?.to ?? airportFor(j.to)
      if (!from || !to || flights.some((f) => f.from === from && f.to === to && f.depart.slice(0, 10) === date)) continue
      if (!coded) guessedAirports.push(`${from} for ${j.from.name}`, `${to} for ${j.to.name}`)
      flights.push({ airline: coded?.airline ?? '', number: coded?.number ?? '', from, to, depart: depart || `${date}T09:00`, arrive, seat: coded?.seat ?? '', confirmation: coded?.confirmation ?? '', who: coded?.who ?? null })
    } else {
      const target = cities.find((c) => fold(c.name) === fold(j.to.name) && c.arrive === date) ?? cities.find((c) => fold(c.name) === fold(j.to.name))
      if (target) target.rides.unshift({ mode: j.mode, depart, arrive, note: j.raw.slice(0, 160) })
    }
  }

  return {
    title: title || (cities[0] ? `Trip to ${cities[0].name}` : 'New trip'),
    start,
    end,
    cities,
    flights,
    undated: !allDates.length,
    unplaced: [...new Set(unplaced)],
    skipped: [...new Set(skipped)],
    guessedAirports: [...new Set(guessedAirports)],
  }
}

export async function readPlan(file: File, names: { a: string; b: string }): Promise<DraftPlan> {
  let lines: string[]
  try {
    lines = await readPdfLines(file, 30)
  } catch {
    throw new Error('That file couldn’t be opened as a PDF. If it is password-protected, save an unlocked copy first.')
  }
  if (lines.join('').length < 20) throw new Error('This PDF has no text to read. It is probably a scan, so add the trip by hand instead.')
  const plan = await parsePlan(lines, names, file.name)
  if (!plan.cities.length) throw new Error('No cities with dated days were found in that PDF. It needs day headings with a date or “Day 1”, and the city either in each day’s heading or on a line of its own above its days.')
  return plan
}

/** Builds the trip itself from what was read: cities with their journeys and places, stays and flights. */
export async function planToMoment(plan: DraftPlan): Promise<Moment> {
  const cities: CityStop[] = plan.cities.map((c, i) => {
    const prev = i > 0 ? plan.cities[i - 1] : null
    const rides: Transport[] = !prev
      ? []
      : (c.rides.length ? c.rides.slice(0, 2) : [{ mode: 'train' as Mode, depart: '', arrive: '', note: 'How you got here was not in the PDF. Edit this to set it.' }]).map((r) => ({
          id: uid(), mode: r.mode, from_name: prev.name, from_lat: prev.lat, from_lng: prev.lng, depart: r.depart, arrive: r.arrive, operator: '', number: '', seat: '', confirmation: '', note: r.note,
        }))
    return {
      id: uid(), name: c.name, country: c.country, lat: c.lat, lng: c.lng, arrive: c.arrive, leave: c.leave, note: '',
      transports: rides,
      spots: c.spots.map((p) => ({ id: uid(), name: p.name, kind: p.kind, done: c.leave < todayStr(), note: p.note, lat: null, lng: null, photo_id: null, web_pic: true })),
    }
  })
  const stays: Stay[] = plan.cities.filter((c) => c.stay).map((c) => ({ id: uid(), name: c.stay, city: c.name, check_in: c.arrive, check_out: c.leave, confirmation: '', note: c.stayNote }))
  const flights: Flight[] = []
  for (const t of plan.flights.filter((f) => f.from.length === 3 && f.to.length === 3)) {
    const [x, y] = await Promise.all([findAirport(t.from), findAirport(t.to)])
    flights.push({
      id: uid(), who: t.who ?? 'both', airline: t.airline, number: t.number, from: t.from, from_city: x?.name ?? '', from_lat: x?.lat ?? null, from_lng: x?.lng ?? null,
      to: t.to, to_city: y?.name ?? '', to_lat: y?.lat ?? null, to_lng: y?.lng ?? null, depart: t.depart || `${plan.start}T09:00`, arrive: t.arrive, seat: t.seat, confirmation: t.confirmation,
    })
  }
  const first = cities[0]
  return {
    id: uid(), title: plan.title, kind: 'trip', place: first.name, country: first.country, lat: first.lat, lng: first.lng,
    start_date: plan.start, end_date: plan.end > plan.start ? plan.end : null, story: '', cover_id: null, flights, stays, cities, spots: [], created_at: nowIso(),
  }
}
