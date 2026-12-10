import type { CityStop, Flight, Mode, Moment, SpotKind, Stay, Transport } from './types'
import { cityIndex, fold, searchCitiesOnline, type CityHit } from './places'
import { findDates, findTimes, parseTicket, readPdfLines, type TicketFlight } from './ticket'
import { findAirport, haversineKm } from './geo'
import { addDays, daysBetween, nowIso, todayStr, uid } from './util'

/**
 * Turns a day-by-day itinerary PDF into a draft plan.
 *
 * Itineraries have no standard layout, so this is pattern matching. It looks for day headings
 * ("Day 3", or a line that starts with a date), finds a city in each heading using the built-in
 * city list (and the online search for small towns), and files the lines under each heading as
 * transport, a place to stay, or places to visit. The result is saved as a trip straight away,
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
}

const DAY_RE = /^\s*day\s*(\d{1,2})\b[\s:.–—-]*/i
const BULLET_RE = /^\s*(?:[•·▪◦●■*–—-]|\d{1,2}[.)])\s+/
const TIME_OF_DAY_RE = /^\s*(?:early |late )?(?:morning|afternoon|evening|night|sunrise|sunset|optional)\s*:?\s+/i
const VERB_RE = /^\s*(?:visit(?:ing)?|see|explore|tour(?: of)?|walk(?: around| through| to)?|hike(?: to)?|stroll(?: through| around)?|lunch at|dinner at|breakfast at|drinks at)\s+/i
const HOTEL_LABEL_RE = /^\s*(?:(?:hotel|accommodation|lodging|stay|sleep|overnight)\s*[:–—-]\s*|(?:stay(?:ing)? at|sleep(?:ing)? at|overnight (?:at|in)|check[\s-]?in at|accommodation at)\s+)(.+)$/i
const DAY_TRIP_RE = /\b(?:day[\s-]?trip|excursion|side trip)\b(?:\s+(?:to|from \S+ to))?\s*/i
const TAIL_RE = /\s(?:for|at|before|after)\s(?:lunch|dinner|breakfast|brunch|drinks|coffee|sunset|sunrise|dusk|dawn|night)\b/i
const HOTEL_WORD_RE = /\b(hotel|ryokan|hostel|guest\s?house|inn|resort|lodge|b&b|airbnb|apartment|villa|riad|cabins?)\b/i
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

interface Day {
  date: string
  heading: string
  lines: string[]
}

export async function parsePlan(lines: string[], names: { a: string; b: string }): Promise<DraftPlan> {
  const today = todayStr()
  const { byName, toHit, maxWords } = await cityIndex()
  const all = lines.join('\n')

  // The site is mostly a record of trips already taken, so a plan with no year printed is read as
  // the most recent time those dates came round (or the coming weeks, for a trip about to start).
  const allDates = datesIn(all, addDays(today, -120)).map((d) => d.date).sort()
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

  // 1. Split into days.
  const days: Day[] = []
  let title = ''
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    const dayNo = line.match(DAY_RE)
    const dated = datesIn(line.slice(0, 40), firstDate || today)[0]
    // A heading either starts with its date, or is "Day 3" with the date just after.
    const startsWithDate = dated && (dated.at <= 6 || (dayNo != null && dated.at <= 26))
    if (dayNo || startsWithDate) {
      const prev = days[days.length - 1]
      let date = startsWithDate ? dated!.date : ''
      if (!date && dayNo && firstDate) date = addDays(firstDate, Number(dayNo[1]) - 1)
      if (!date) date = prev ? addDays(prev.date, 1) : firstDate || today
      days.push({ date, heading: line.replace(DAY_RE, ''), lines: [] })
    } else if (days.length) {
      days[days.length - 1].lines.push(line)
    } else if (!title && line.length >= 4 && line.length <= 70 && !findDates(line, today).length) {
      title = line
    }
  }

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
      cities: found.map((c, i) => ({ ...c, arrive: addDays(start, i * each), leave: i === found.length - 1 ? last : addDays(start, (i + 1) * each), rides: [], spots: [], stay: '' })),
      flights: await parseTicket(lines, names, start).catch(() => []),
      undated: !allDates.length,
      unplaced: [],
    }
  }

  // 2. A city for each day: the last one named in its heading, else the same as the day before.
  const unplaced: string[] = []
  const cities: DraftCity[] = []
  const flights: TicketFlight[] = []
  let current: DraftCity | null = null
  for (const day of days) {
    const heading = day.heading.replace(/\([^)]*\)/g, ' ')

    // Flights are read day by day, so each one gets the date of the day it is written under.
    const flightLines = [day.heading, ...day.lines].filter((l) => FLIGHT_RE.test(l))
    if (flightLines.length) {
      for (const f of await parseTicket(flightLines, names, day.date).catch(() => [])) {
        if (f.from.length !== 3 || f.to.length !== 3 || flights.some((x) => x.from === f.from && x.to === f.to && x.number === f.number)) continue
        const own = flightLines.find((l) => f.number && l.replace(/\s/g, '').includes(f.number.replace(/\s/g, ''))) ?? flightLines.join(' ')
        flights.push({ ...f, depart: `${day.date}T${f.depart.slice(11) || findTimes(own)[0] || '09:00'}`, arrive: '' })
      }
    }

    // A day trip leaves the bags where they are: it becomes a place to visit, not a new city.
    if (current && DAY_TRIP_RE.test(heading)) {
      const to = heading.replace(/^.*?\b(?:day[\s-]?trip|excursion|side trip)\b(?:\s+(?:to|from \S+ to))?\s*/i, '').replace(/\s*[–—:,;-]\s.*$/, '').trim()
      if (to.length >= 3 && to.length <= 50 && current.spots.length < 12) current.spots.push({ name: to, kind: 'sight', note: `Day trip on day ${days.indexOf(day) + 1}.` })
      current.leave = day.date
      for (const line of day.lines) {
        if (!BULLET_RE.test(line) || current.spots.length >= 12) continue
        const text = line.replace(BULLET_RE, '').trim()
        if (text.length >= 3 && text.length <= 60 && !current.spots.some((s) => fold(s.name) === fold(text))) current.spots.push({ name: text, kind: guessKind(text), note: to ? `On the day trip to ${to}.` : '' })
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
      if (guess && guess.length >= 3 && !findDates(guess, today).length) {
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
      current = { ...here, arrive: day.date, leave: day.date, rides: [], spots: [], stay: '' }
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

    // 3. File the lines under the heading.
    for (const line of day.lines) {
      const hotel = line.match(HOTEL_LABEL_RE)
      if (hotel || (HOTEL_WORD_RE.test(line) && line.length <= 70 && !BULLET_RE.test(line))) {
        if (!current.stay) current.stay = (hotel ? hotel[1] : line).replace(/\s*[(,;–—-]\s*.*$/, '').replace(/[.:]$/, '').trim().slice(0, 60)
        continue
      }
      if (FLIGHT_RE.test(line) || current.rides.some((r) => r.note === line.replace(BULLET_RE, '').slice(0, 160))) continue
      const bullet = BULLET_RE.test(line)
      const body = line.replace(BULLET_RE, '').replace(TIME_OF_DAY_RE, '')
      const verb = VERB_RE.test(body)
      if (!bullet && !verb) continue
      const text = body.replace(VERB_RE, '').trim()
      if (MODES.some(([re]) => re.test(text)) && /\b(to|from)\b/i.test(text)) continue // a journey, not a place
      const marks = [text.search(/\s[–—-]\s|[:(.;]|,\s/), text.search(TAIL_RE)].filter((n) => n > 2)
      const cut = marks.length ? Math.min(...marks) : -1
      const name = (cut > 2 ? text.slice(0, cut) : text).replace(/^the\s+/i, '').trim()
      const note = cut > 2 ? text.slice(cut).replace(/^[\s–—:(.;,-]+/, '').replace(/[.)]+$/, '').trim() : ''
      if (name.length < 3 || name.length > 60 || current.spots.length >= 12 || current.spots.some((s) => fold(s.name) === fold(name))) continue
      current.spots.push({ name: /\p{Lu}/u.test(name) ? name : name.replace(/^\p{Ll}/u, (c) => c.toUpperCase()), kind: kindOf(name, note), note: note.replace(/^\p{Ll}/u, (c) => c.toUpperCase()).slice(0, 200) })
    }
  }

  const start = cities[0]?.arrive ?? days[0].date
  const lastDay = days[days.length - 1].date
  const end = allDates.length && allDates[allDates.length - 1] > lastDay && daysBetween(lastDay, allDates[allDates.length - 1]) <= 2 ? allDates[allDates.length - 1] : lastDay
  if (cities.length) cities[cities.length - 1].leave = end

  return {
    title: title || (cities[0] ? `Trip to ${cities[0].name}` : 'New trip'),
    start,
    end,
    cities,
    flights,
    undated: !allDates.length,
    unplaced: [...new Set(unplaced)],
  }
}

export async function readPlan(file: File, names: { a: string; b: string }): Promise<DraftPlan> {
  let lines: string[]
  try {
    lines = await readPdfLines(file, 30)
  } catch {
    throw new Error('That file couldn’t be opened as a PDF. If it is password-protected, save an unlocked copy first.')
  }
  if (lines.join('').length < 20) throw new Error('This PDF has no text to read. It is probably a scan, so build the plan by hand instead.')
  const plan = await parsePlan(lines, names)
  if (!plan.cities.length) throw new Error('No cities were recognised in that PDF. It works best on plans laid out day by day, with the city in each day’s heading.')
  return plan
}

/** Builds the trip itself from what was read: cities with their journeys and places, stays and flights. */
export async function planToMoment(plan: DraftPlan): Promise<Moment> {
  const cities: CityStop[] = plan.cities.map((c, i) => {
    const prev = i > 0 ? plan.cities[i - 1] : null
    const rides: Transport[] = !prev
      ? []
      : (c.rides.length ? c.rides : [{ mode: 'train' as Mode, depart: '', arrive: '', note: 'How you got here was not in the PDF. Edit this to set it.' }]).map((r) => ({
          id: uid(), mode: r.mode, from_name: prev.name, from_lat: prev.lat, from_lng: prev.lng, depart: r.depart, arrive: r.arrive, operator: '', number: '', seat: '', confirmation: '', note: r.note,
        }))
    return {
      id: uid(), name: c.name, country: c.country, lat: c.lat, lng: c.lng, arrive: c.arrive, leave: c.leave, note: '',
      transports: rides,
      spots: c.spots.map((p) => ({ id: uid(), name: p.name, kind: p.kind, done: c.leave < todayStr(), note: p.note, lat: null, lng: null, photo_id: null, web_pic: true })),
    }
  })
  const stays: Stay[] = plan.cities.filter((c) => c.stay).map((c) => ({ id: uid(), name: c.stay, city: c.name, check_in: c.arrive, check_out: c.leave, confirmation: '', note: '' }))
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
