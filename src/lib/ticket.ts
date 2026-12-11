import { brandIn } from './brands'
import type { Who } from './types'
import { loadAirports } from './geo'
import { cityFinder, fold } from './places'
import { airportNamedIn, mainAirport } from './airportSearch'
import { addDays } from './util'

/**
 * Reads flight details out of a ticket or itinerary PDF, in the browser.
 *
 * Tickets have no common layout, so this is pattern matching, not understanding: it looks for
 * flight numbers, airport codes, dates, times, a booking reference and seats, and groups what it
 * finds around each flight number. The form shows the result for checking before anything is saved.
 * Scanned tickets (pictures of text) contain no text to read and are reported as such.
 */

/** Booking sites and agencies that print their own name on the e-tickets they issue. */
const AGENCY_RE = /\b(trip\.com|expedia|booking\.com|kayak|priceline|makemytrip|cleartrip|kiwi\.com|edreams|hopper|travelocity|orbitz|flighthub|cheapoair|agoda|flight centre)\b/i

export interface TicketFlight {
  airline: string
  number: string
  from: string
  to: string
  depart: string // YYYY-MM-DDTHH:mm, or '' when not found
  arrive: string
  seat: string
  confirmation: string
  who: Who | null
  /** True when the airports were worked out from city names because no airport codes were printed. */
  guessed?: boolean
  /** The passenger this copy is for and their e-ticket number, when the ticket lists passengers. */
  passenger?: string
  ticket?: string
  /** The booking site or agency named on the ticket, e.g. "Trip.com". */
  bookedVia?: string
  /** True when two passengers were found but neither name matched the names in Settings, so who is who is a guess. */
  whoGuessed?: boolean
}

/** Two-letter airline codes worth recognising without the word "flight" next to them. */
const AIRLINES: Record<string, string> = {
  AC: 'Air Canada', WS: 'WestJet', PD: 'Porter Airlines', TS: 'Air Transat', F8: 'Flair Airlines',
  AA: 'American Airlines', DL: 'Delta Air Lines', UA: 'United Airlines', AS: 'Alaska Airlines', B6: 'JetBlue', WN: 'Southwest Airlines', NK: 'Spirit Airlines', F9: 'Frontier Airlines', HA: 'Hawaiian Airlines',
  AM: 'Aeroméxico', Y4: 'Volaris', VB: 'Viva Aerobus', CM: 'Copa Airlines', AV: 'Avianca', LA: 'LATAM Airlines', AR: 'Aerolíneas Argentinas', G3: 'GOL', AD: 'Azul',
  BA: 'British Airways', VS: 'Virgin Atlantic', U2: 'easyJet', FR: 'Ryanair', EI: 'Aer Lingus', LH: 'Lufthansa', LX: 'SWISS', OS: 'Austrian Airlines', SN: 'Brussels Airlines', EW: 'Eurowings',
  AF: 'Air France', KL: 'KLM', IB: 'Iberia', VY: 'Vueling', TP: 'TAP Air Portugal', AZ: 'ITA Airways', SK: 'SAS', AY: 'Finnair', DY: 'Norwegian', FI: 'Icelandair', LO: 'LOT Polish Airlines', W6: 'Wizz Air', A3: 'Aegean Airlines', TK: 'Turkish Airlines', PC: 'Pegasus Airlines',
  EK: 'Emirates', QR: 'Qatar Airways', EY: 'Etihad Airways', FZ: 'flydubai', G9: 'Air Arabia', SV: 'Saudia', GF: 'Gulf Air', WY: 'Oman Air', KU: 'Kuwait Airways', RJ: 'Royal Jordanian', LY: 'El Al', MS: 'EgyptAir',
  ET: 'Ethiopian Airlines', KQ: 'Kenya Airways', SA: 'South African Airways', AT: 'Royal Air Maroc',
  AI: 'Air India', '6E': 'IndiGo', UK: 'Vistara', IX: 'Air India Express', SG: 'SpiceJet', QP: 'Akasa Air', UL: 'SriLankan Airlines', BG: 'Biman Bangladesh', PK: 'Pakistan International',
  SQ: 'Singapore Airlines', TR: 'Scoot', CX: 'Cathay Pacific', JL: 'Japan Airlines', NH: 'ANA', KE: 'Korean Air', OZ: 'Asiana Airlines', BR: 'EVA Air', CI: 'China Airlines', TG: 'Thai Airways', MH: 'Malaysia Airlines', AK: 'AirAsia', GA: 'Garuda Indonesia', VN: 'Vietnam Airlines', PR: 'Philippine Airlines', CA: 'Air China', MU: 'China Eastern', CZ: 'China Southern', HU: 'Hainan Airlines',
  QF: 'Qantas', VA: 'Virgin Australia', JQ: 'Jetstar', NZ: 'Air New Zealand', FJ: 'Fiji Airways',
}

/** Three-letter words that are also airport codes but almost never mean the airport on a ticket. */
const NOT_AIRPORTS = new Set(
  'THE AND FOR YOU ALL ANY NOT MON TUE WED THU FRI SAT SUN JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC PNR REF TAX FEE VAT GST HST USD CAD EUR GBP INR AUD JPY BAG PCS ADT CHD INF MRS DOB ETK ARR DEP VIA NON ONE TWO OUR HAS ARE WAS MAX MIN KGS LBS SEQ PER PAX ECO BUS AIR FLY NET WEB APP ADD END NEW OLD GET SET USE OUT OFF TOP TIP BOX ROW AGE SEX KEY PIN PAY DUE EST UTC GMT TBA TBC YES ETA ETD ITS HIS HER WHO WAY DAY'.split(' '),
)

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const pad = (n: number) => String(n).padStart(2, '0')

function iso(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  return `${y}-${pad(m)}-${pad(d)}`
}

const gap = (a: string, b: string) => Math.abs(+new Date(a) - +new Date(b))

/** Every date in a piece of text, in reading order. `near` settles missing years and day/month order. */
export function findDates(text: string, near: string): { at: number; date: string }[] {
  const out: { at: number; date: string }[] = []
  const nearYear = Number(near.slice(0, 4))
  const year = (raw: string | undefined, m: number, d: number) => {
    if (raw) return raw.length === 2 ? 2000 + Number(raw) : Number(raw)
    // No year printed: take whichever of the neighbouring years lands closest to the trip.
    return [nearYear - 1, nearYear, nearYear + 1].sort((a, b) => gap(iso(a, m, d) ?? near, near) - gap(iso(b, m, d) ?? near, near))[0]
  }
  const push = (at: number, date: string | null) => date && out.push({ at, date })

  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s./-]*${MONTH_RE}(?![a-z])\\.?,?[\\s./-]*(\\d{4}|\\d{2})?(?!\\d|:)`, 'gi'))) {
    const mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1
    push(m.index, iso(year(m[3], mo, Number(m[1])), mo, Number(m[1])))
  }
  for (const m of text.matchAll(new RegExp(`\\b${MONTH_RE}(?![a-z])\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d|:)(?:,?\\s*(\\d{4}))?`, 'gi'))) {
    const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1
    push(m.index, iso(year(m[3], mo, Number(m[2])), mo, Number(m[2])))
  }
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) push(m.index, iso(Number(m[1]), Number(m[2]), Number(m[3])))
  for (const m of text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)) {
    const a = Number(m[1])
    const b = Number(m[2])
    const y = Number(m[3])
    const dayFirst = iso(y, b, a)
    const monthFirst = iso(y, a, b)
    // 03/04 could be 3 April or 4 March: keep the reading closest to the trip's own dates.
    push(m.index, dayFirst && monthFirst ? (gap(dayFirst, near) <= gap(monthFirst, near) ? dayFirst : monthFirst) : dayFirst ?? monthFirst)
  }
  const seen = new Set<number>()
  return out.sort((x, y) => x.at - y.at).filter((d) => !seen.has(d.at) && seen.add(d.at))
}

export function findTimes(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\s?([ap])\.?m\.?(?![a-z])|(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/gi)) {
    let h = Number(m[1] ?? m[4])
    const min = m[2] ?? m[5]
    const half = m[3]?.toLowerCase()
    if (half === 'p' && h < 12) h += 12
    if (half === 'a' && h === 12) h = 0
    out.push(`${pad(h)}:${min}`)
  }
  return out
}

function findAirports(text: string, known: Set<string>): string[] {
  const valid = (c: string) => known.has(c)
  const uniq = (list: string[]) => list.filter((c, i) => list.indexOf(c) === i)
  // Strongest first: codes in brackets, then codes joined by an arrow, dash or "to", then bare codes.
  const bracketed = uniq([...text.matchAll(/\(([A-Z]{3})\)/g)].map((m) => m[1]).filter(valid))
  if (bracketed.length >= 2) return bracketed
  const pair = text.match(/\b([A-Z]{3})\s*(?:-|–|—|→|>|\/|\bto\b)\s*([A-Z]{3})\b/)
  if (pair && valid(pair[1]) && valid(pair[2])) return [pair[1], pair[2]]
  const bare = uniq([...text.matchAll(/(?<![A-Za-z0-9])([A-Z]{3})(?![A-Za-z0-9])/g)].map((m) => m[1]).filter((c) => valid(c) && !NOT_AIRPORTS.has(c)))
  return uniq([...bracketed, ...bare])
}

/** Turns the lines of a ticket into flights. `near` is the trip's start date. */
/** Some tickets print times with a look-alike colon ("00 ∶ 15"); make them ordinary. */
const tidy = (line: string) => line.replace(/(\d)\s*[∶：﹕]\s*(\d)/g, '$1:$2')

const DEP_RE = /^\s*(?:departure|departs|departing|depart)\b/i
const ARR_RE = /^\s*(?:arrival|arrives|arriving|arrive)\b/i

/** Passenger names, in the order printed: "SU (First name) ZHANG (Last name)", "SU ZHANG (Adults)", "NAG/SAURADIP MR". */
function findPassengers(all: string): string[] {
  const flat = all.replace(/\s+/g, ' ')
  const out: string[] = []
  const add = (name: string) => {
    const clean = name.replace(/\s+/g, ' ').trim().toUpperCase()
    if (clean.length >= 4 && !out.includes(clean)) out.push(clean)
  }
  // The values of a table row can sit between the two halves of a name, so allow a few words in between.
  for (const m of flat.matchAll(/([\p{Lu}][\p{L}'-]+)\s*\(First(?:\s+[^()]{0,40})?\s*name\)\s*([\p{Lu}][\p{L}'-]+)\s*\(Last\s*name\)/gu)) add(`${m[1]} ${m[2]}`)
  for (const m of all.matchAll(/^\s*([\p{Lu}][\p{Lu}' -]{2,40}?)\s*\((?:adults?|child(?:ren)?|infants?)\)/gimu)) add(m[1])
  for (const m of flat.matchAll(/\b([A-Z][A-Z'-]+)\/([A-Z][A-Z' -]+?)\s+(?:MR|MRS|MS|MISS|MSTR)\b/g)) add(`${m[2]} ${m[1]}`)
  return out
}

/** Which of the two of you a passenger name is: a first name in Settings that starts, or is started by, one of the name's words. */
function whoIs(passenger: string, names: { a: string; b: string }): Who | null {
  const words = fold(passenger).split(/[^a-z]+/).filter((w) => w.length >= 3)
  const hit = (name: string) => {
    const n = fold(name)
    return n.length >= 3 && words.some((w) => w.startsWith(n) || n.startsWith(w))
  }
  const a = hit(names.a)
  const b = hit(names.b)
  return a && !b ? 'a' : b && !a ? 'b' : null
}

export async function parseTicket(rawLines: string[], names: { a: string; b: string }, near: string): Promise<TicketFlight[]> {
  const lines = rawLines.map(tidy)
  const airportMap = await loadAirports()
  const known = new Set(airportMap.keys())
  const all = lines.join('\n')

  const ref = all.match(/(?:booking\s*(?:ref(?:erence)?|code|number|no\.?)|confirmation(?:\s*(?:code|number|no\.?))?|record\s*locator|reservation\s*(?:code|number|no\.?)|airline\s*ref(?:erence)?|\bPNR\b|locator)\s*[:#-]?\s*([A-Z0-9]{5,8})\b/i)
  // The airline's own reference often sits right after the e-ticket number in a passenger table.
  const afterTicket = all.match(/\b\d{3}[- ]?\d{10}\s+([A-Z0-9]{5,7})\b/)
  const confirmation = ref && /[A-Z]/.test(ref[1]) && ref[1] === ref[1].toUpperCase() ? ref[1] : afterTicket && /[A-Z]/.test(afterTicket[1]) ? afterTicket[1] : ''

  const agency = all.match(AGENCY_RE)?.[0]
  const bookedVia = agency ? brandIn(agency)?.name ?? '' : ''

  const mentions = (name: string) => name.trim().length >= 3 && new RegExp(`\\b${name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(all)
  const hasA = mentions(names.a)
  const hasB = mentions(names.b)
  const who: Who | null = hasA && hasB ? 'both' : hasA ? 'a' : hasB ? 'b' : null

  // Where each flight number sits.
  const marks: { line: number; code: string; digits: string }[] = []
  lines.forEach((text, line) => {
    const flightWord = /\b(flight|flt|vol|flug|vuelo)\b/i.test(text)
    for (const m of text.matchAll(/(?<![A-Za-z0-9])([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?(\d{1,4})(?![A-Za-z0-9:/.-])/g)) {
      if (!AIRLINES[m[1]] && !flightWord) continue
      if (!marks.some((x) => x.code === m[1] && x.digits === m[2])) marks.push({ line, code: m[1], digits: m[2] })
    }
  })

  // Tickets that print "Vancouver to Quebec" with no airport codes: the cities are looked up and
  // each one's main airport is used. The city list is only loaded when a flight needs it.
  let cities: Awaited<ReturnType<typeof cityFinder>> | null = null
  const byCity = (text: string): string[] => {
    if (!cities) return []
    const found = cities.find(text.replace(/\([^)]*\)/g, ' '), null)
    const codes: string[] = []
    for (const c of found) {
      const code = mainAirport(airportMap, c)?.code
      if (code && !codes.includes(code)) codes.push(code)
      if (codes.length === 2) break
    }
    return codes
  }

  const build = (text: string, mark?: { code: string; digits: string }): TicketFlight => {
    let airports = findAirports(text, known)
    let guessed = false
    if (airports.length < 2) {
      const named = byCity(text)
      if (named.length === 2) {
        airports = named
        guessed = true
      }
    }
    const dates = findDates(text, near)
    const times = findTimes(text)
    const day = dates[0]?.date ?? ''
    let depart = day && times[0] ? `${day}T${times[0]}` : day ? `${day}T09:00` : ''
    let arrive = ''
    if (day && times[1]) {
      const landDay = dates[1] && dates[1].date >= day && gap(dates[1].date, day) <= 2 * 86400000 ? dates[1].date : day
      arrive = `${landDay}T${times[1]}`
      if (arrive < depart) arrive = `${addDays(landDay, 1)}T${times[1]}` // lands after midnight
    }
    if (!times[0]) depart = day ? `${day}T09:00` : ''
    const seat = text.match(/\bseats?\b\s*[:#-]?\s*(\d{1,2}[A-K])\b/i)
    return {
      airline: mark ? AIRLINES[mark.code] ?? '' : '',
      number: mark ? `${mark.code} ${mark.digits}` : '',
      from: airports[0] ?? '',
      to: airports[1] ?? '',
      depart,
      arrive,
      seat: seat ? seat[1].toUpperCase() : '',
      confirmation,
      who,
      ...(guessed ? { guessed } : {}),
      ...(bookedVia ? { bookedVia } : {}),
    }
  }

  const read = (): TicketFlight[] => {
    if (!marks.length) {
      const only = build(all)
      return only.from && only.to ? [only] : []
    }
    return byMark()
  }
  const byMark = (): TicketFlight[] => {
    marks.sort((x, y) => x.line - y.line)
    return marks
      .map((mark, i) => {
      const start = Math.max(i ? marks[i - 1].line + 1 : 0, mark.line - 2)
      const end = Math.min(lines.length, marks[i + 1] ? Math.max(mark.line + 1, marks[i + 1].line - 1) : mark.line + 12)
      let found = build(lines.slice(start, Math.max(end, mark.line + 1)).join('\n'), mark)
      // "Departure 00:15, December 23, 2026, Vancouver International Airport" and its "Arrival" twin
      // say everything about one flight on two lines, so they are trusted over the surrounding text.
      const dep = labelled(DEP_RE, mark.line)
      const arr = labelled(ARR_RE, mark.line)
      if (dep && arr) {
        const from = airportOn(dep)
        const to = airportOn(arr)
        const d = findDates(dep, near)[0]?.date
        const t = findTimes(dep)[0]
        const ad = findDates(arr, near)[0]?.date ?? d
        const at = findTimes(arr)[0]
        found = {
          ...found,
          ...(from && to && from !== to ? { from, to, guessed: undefined } : {}),
          ...(d ? { depart: `${d}T${t ?? '09:00'}` } : {}),
          ...(d && ad && at ? { arrive: `${ad}T${at}` } : {}),
        }
        if (found.guessed === undefined) delete found.guessed
      }
      // A date printed once at the top of the ticket applies to a flight that shows none of its own.
      if (!found.depart) {
        const before = findDates(lines.slice(0, mark.line + 1).join('\n'), near).pop()
        if (before) found = { ...found, depart: `${before.date}T09:00` }
      }
      return found
    })
      .filter((f) => f.from || f.to || f.depart)
  }

  /** The nearest line with that label around a flight number: just above it first, then below. */
  const labelled = (re: RegExp, at: number): string | null => {
    for (const i of [at - 1, at - 2, at - 3, at - 4, at, at + 1, at + 2, at + 3, at + 4, at + 5]) {
      const text = lines[i]
      if (text && re.test(text) && (findTimes(text).length || findDates(text, near).length)) return text
    }
    return null
  }
  /** The airport a line names: a code in brackets, the airport's full name, or failing that its city. */
  const airportOn = (text: string): string => {
    const code = findAirports(text, known)[0]
    if (code && new RegExp(`\\(${code}\\)|\\b${code}\\b(?=\\s*[-,)]|$)`).test(text) && /\(/.test(text)) return code
    return airportNamedIn(airportMap, text)?.code ?? ''
  }

  // Each passenger gets their own copy of every flight, with their own e-ticket number.
  const passengers = findPassengers(all)
  const tickets = [...all.matchAll(/\b(\d{3})[- ]?(\d{10})\b/g)].map((m) => `${m[1]}-${m[2]}`).filter((t, i, list) => list.indexOf(t) === i)
  const perPerson = (flights: TicketFlight[]): TicketFlight[] => {
    if (passengers.length === 1) {
      const one = whoIs(passengers[0], names)
      return flights.map((f) => ({ ...f, who: one ?? f.who, passenger: passengers[0], ...(tickets.length === 1 ? { ticket: tickets[0] } : {}) }))
    }
    if (passengers.length !== 2) return flights
    let [x, y] = passengers.map((p) => whoIs(p, names))
    const guessedWho = !x && !y
    if (x && !y) y = x === 'a' ? 'b' : 'a'
    else if (y && !x) x = y === 'a' ? 'b' : 'a'
    else if (guessedWho || x === y) [x, y] = ['a', 'b']
    const people = [x!, y!]
    return flights.flatMap((f) => passengers.map((p, i) => ({ ...f, who: people[i], passenger: p, ...(tickets.length === passengers.length ? { ticket: tickets[i] } : {}), ...(guessedWho ? { whoGuessed: true } : {}) })))
  }

  const first = read()
  if (first.length && first.every((f) => f.from && f.to)) return perPerson(first)
  // Some airports are missing: bring in the city list and read again.
  cities = await cityFinder()
  const second = read()
  return perPerson(second.length ? second : first)
}

/** Pulls the text out of a PDF, one string per printed line. */
export async function readPdfLines(file: File, maxPages = 6): Promise<string[]> {
  // The worker module is loaded on the page itself so nothing has to be fetched from another address.
  const [pdfjs] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.min.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs')])
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
  const lines: string[] = []
  for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
    const page = await doc.getPage(n)
    const content = await page.getTextContent()
    const rows = new Map<number, { x: number; s: string }[]>()
    for (const item of content.items as { str?: string; transform?: number[] }[]) {
      if (!item.str || !item.transform) continue
      const y = Math.round(item.transform[5] / 3) * 3 // text within 3 points of height is one line
      rows.set(y, [...(rows.get(y) ?? []), { x: item.transform[4], s: item.str }])
    }
    for (const y of [...rows.keys()].sort((a, b) => b - a)) {
      const text = rows.get(y)!.sort((a, b) => a.x - b.x).map((r) => r.s).join(' ').replace(/\s+/g, ' ').trim()
      if (text) lines.push(tidy(text))
    }
  }
  await doc.loadingTask.destroy()
  return lines
}

export async function readTicket(file: File, names: { a: string; b: string }, near: string): Promise<TicketFlight[]> {
  let lines: string[]
  try {
    lines = await readPdfLines(file)
  } catch {
    throw new Error('That file couldn’t be opened as a PDF. If it is password-protected, save an unlocked copy first.')
  }
  if (lines.join('').length < 20) throw new Error('This PDF has no text to read. It is probably a scan or a photo of a ticket, so type the details in instead.')
  const flights = await parseTicket(lines, names, near)
  if (!flights.length) throw new Error('No flights were recognised in that PDF. Type the details in instead.')
  return flights
}
