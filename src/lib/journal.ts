import type { Media, Moment, Settings } from './types'
import { modeOf } from './cities'
import { flow } from './journalFit'
import { flightKm } from './stats'
import { daysBetween, fmtRange, parseDate, plural, todayStr } from './util'

/** A day written out in full, as it heads a journal entry. */
export const longDate = (d: string) => parseDate(d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

/**
 * The journal: one book per trip.
 *
 * A book is put together from two things. What the site already knows about the trip (dates,
 * cities, flights, places, photos) is written up as "what happened". What you add yourself is
 * a list of entries: a date, a title, some text, a few of the trip's photos. An entry's text can
 * be typed, or read off a photo of a handwritten page.
 *
 * Entries are kept with the other shared values (the `shared_config` table), one row each, so
 * both of you see them; without that table they stay in this browser.
 */

export interface JournalEntry {
  id: string
  moment_id: string
  date: string // YYYY-MM-DD
  title: string
  text: string
  /** Photos of the trip shown with the entry (ids of its media). */
  photo_ids: string[]
  /** The text was read off a photo of a written page. */
  scanned?: boolean
  updated_at: string
}

const LOCAL = 'journal:v1'
export function localJournal(): JournalEntry[] {
  try {
    const list = JSON.parse(window.localStorage.getItem(LOCAL) ?? '[]')
    return Array.isArray(list) ? list.filter(isEntry) : []
  } catch {
    return []
  }
}
export function keepLocalJournal(entries: JournalEntry[]) {
  try {
    window.localStorage.setItem(LOCAL, JSON.stringify(entries))
  } catch {
    /* storage off or full */
  }
}
export const isEntry = (v: unknown): v is JournalEntry => !!v && typeof v === 'object' && typeof (v as JournalEntry).id === 'string' && typeof (v as JournalEntry).moment_id === 'string' && typeof (v as JournalEntry).text === 'string'

const list = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`)
const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
const say = (n: number, one: string, many = `${one}s`) => `${NUM[n] ?? n} ${n === 1 ? one : many}`

/** "What happened", written from what the trip holds. Plain sentences, nothing invented. */
export function tripStory(m: Moment, media: Media[], settings: Settings): string[] {
  const end = m.end_date ?? m.start_date
  const days = daysBetween(m.start_date, end) + 1
  const over = end < todayStr()
  const we = `${settings.name_a} and ${settings.name_b}`
  const countries = [...new Set(m.cities.map((c) => c.country).filter(Boolean))]
  const out: string[] = []

  const where = m.cities.length ? list(m.cities.map((c) => c.name)) : m.place
  const span = say(days, 'day')
  out.push(`${span[0].toUpperCase()}${span.slice(1)} ${countries.length ? `in ${list(countries)}` : `in ${m.country}`}${m.cities.length > 1 ? `, through ${where}` : where && where !== (countries[0] ?? m.country) ? `, in ${where}` : ''}: ${fmtRange(m.start_date, m.end_date)}.`)

  // Getting there and around
  const flights = new Map<string, { from: string; to: string; who: Set<string>; airline: string }>()
  for (const f of m.flights) {
    const k = `${f.from}|${f.to}|${f.depart.slice(0, 10)}`
    const hit = flights.get(k) ?? { from: f.from_city || f.from, to: f.to_city || f.to, who: new Set<string>(), airline: f.airline }
    hit.who.add(f.who)
    flights.set(k, hit)
  }
  const km = Math.round(m.flights.reduce((n, f) => n + flightKm(f), 0) / (new Set(m.flights.map((f) => f.who)).size > 1 ? 2 : 1))
  if (flights.size) {
    const legs = [...flights.values()].slice(0, 4).map((f) => `${f.from} to ${f.to}`)
    out.push(`${over ? 'We flew' : 'The flights are'} ${list(legs)}${flights.size > 4 ? ' and on' : ''}${km > 0 ? `, about ${km.toLocaleString()} km in the air` : ''}.`)
  }
  const rides = m.cities.flatMap((c, i) => (i > 0 && c.transports[0] ? [`${modeOf(c.transports[0].mode).label.toLowerCase()} from ${m.cities[i - 1].name} to ${c.name}`] : []))
  if (rides.length) out.push(`${over ? 'Between cities we went by' : 'Between cities it is'} ${list(rides)}.`)

  // City by city
  for (const c of m.cities) {
    const nights = Math.max(0, daysBetween(c.arrive, c.leave))
    const stay = m.stays.find((s) => s.city === c.name || (s.check_in >= c.arrive && s.check_in < c.leave))
    const seen = c.spots.filter((s) => (over ? true : s.done)).map((s) => s.name)
    const bits = [`${c.name}${nights ? `, ${say(nights, 'night')}` : ''}${stay ? ` at ${stay.name}` : ''}.`]
    if (seen.length) bits.push(`${over ? 'We went to' : 'So far:'} ${list(seen.slice(0, 7))}${seen.length > 7 ? ` and ${seen.length - 7} more` : ''}.`)
    out.push(bits.join(' '))
  }

  const shots = media.filter((x) => x.moment_id === m.id)
  if (shots.length) out.push(`${we} came back with ${plural(shots.filter((x) => x.kind === 'photo').length, 'photo')}${shots.some((x) => x.kind === 'video') ? ` and ${plural(shots.filter((x) => x.kind === 'video').length, 'video')}` : ''}.`)
  return out
}

/* ───────── Pages ───────── */

export type Page =
  | { kind: 'cover'; title: string; range: string; place: string; image: string | null }
  | { kind: 'story'; heading: string; epigraph: string; paras: string[]; more: boolean }
  | { kind: 'city'; n: number; name: string; country: string; range: string; places: string[]; photos: Media[] }
  | { kind: 'entry'; date: string; title: string; paras: string[]; photos: Media[]; first: boolean; more: boolean; scanned: boolean }
  | { kind: 'photos'; heading: string; photos: Media[] }
  | { kind: 'end'; lines: string[] }
  | { kind: 'blank' }

/**
 * How much fits on a page. The page is set in units of its own width, so the same text fits at
 * every size: 22 lines of body text, about 56 characters to a line.
 */
const LINES = 22
const CPL = 59
const FULL = LINES * CPL - 70
/** Lines taken by the prints on an entry's first page, by how many there are. */
const PRINT_LINES = [0, 10.5, 8.5, 15.5, 12.5]

/** Splits text into pieces that fit a page, breaking between paragraphs and, for a long one, between sentences. */
export function paginate(text: string, first: number, rest: number): string[][] {
  const paras = text.split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean)
  const pages: string[][] = [[]]
  let room = first
  const next = () => {
    pages.push([])
    room = rest
  }
  for (let p of paras) {
    // Chinese, Japanese and Korean characters are about twice as wide as Latin ones, and capitals a little wider.
    const wide = (p.match(/[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/g) ?? []).length
    const caps = (p.match(/[A-Z]/g) ?? []).length
    const k = (p.length + wide * 0.95 + caps * 0.3) / Math.max(1, p.length) // width of an average character here, in Latin lower-case characters
    while (p.length * k > room) {
      if (room < 180 && pages[pages.length - 1].length) {
        next()
        continue
      }
      const fit = Math.max(1, Math.floor(room / k))
      // Break after a sentence if one ends near the bottom of the page, else between words, else wherever the page ends.
      const stop = Math.max(...['. ', '! ', '? ', '。', '！', '？'].map((m) => p.lastIndexOf(m, fit - 1)))
      const space = p.lastIndexOf(' ', fit)
      const at = stop > fit * 0.8 ? stop + 1 : space > fit * 0.5 ? space : fit
      pages[pages.length - 1].push(p.slice(0, at).trim())
      p = p.slice(at).trim()
      next()
    }
    if (p) {
      pages[pages.length - 1].push(p)
      room -= p.length * k + CPL // a paragraph's last line is seldom full: count one line for it
    }
  }
  return pages.filter((pg, i) => pg.length || i === 0)
}

/** The whole book for a trip, page by page. */
export function buildBook(m: Moment, entries: JournalEntry[], media: Media[], settings: Settings, cover: string | null, fontsReady = true): Page[] {
  // In a browser the text is measured against a real page; the character count is only for where there is no page to measure.
  const measured = typeof document !== 'undefined'
  const shots = media.filter((x) => x.moment_id === m.id && x.kind === 'photo')
  const byId = new Map(shots.map((x) => [x.id, x]))
  const used = new Set<string>()
  const pages: Page[] = [{ kind: 'cover', title: m.title, range: fmtRange(m.start_date, m.end_date), place: [...new Set([m.place, m.country].filter(Boolean))].join(', '), image: cover }]

  // What happened
  const storyRoom = LINES - 2.6 - (m.story ? Math.ceil(m.story.length / 48) * 1.15 + 1.3 : 0)
  const storyText = tripStory(m, media, settings).join('\n\n')
  const story = measured ? flow(storyText, { kind: 'story', heading: 'What happened', epigraph: m.story }, fontsReady) : paginate(storyText, Math.max(200, Math.round(storyRoom * CPL) - 80), FULL)
  story.filter((c, i) => c.length || i === 0).forEach((paras, i) => pages.push({ kind: 'story', heading: i === 0 ? 'What happened' : '', epigraph: i === 0 ? m.story : '', paras, more: i < story.length - 1 }))

  // The entries, in date order, each followed by nothing else on its last page
  const mine = entries.filter((e) => e.moment_id === m.id).sort((a, b) => a.date.localeCompare(b.date) || a.updated_at.localeCompare(b.updated_at))
  for (const e of mine) {
    const photos = e.photo_ids.map((id) => byId.get(id)).filter((x): x is Media => !!x).slice(0, 4)
    photos.forEach((x) => used.add(x.id))
    // The first page also carries the date, the title and the prints; what is left is for the text.
    const room = LINES - 1.2 - (e.title ? Math.ceil(e.title.length / 20) * 1.45 + 0.8 : 0) - PRINT_LINES[photos.length] - 0.6
    const chunks = measured
      ? flow(e.text, { kind: 'entry', date: longDate(e.date), title: e.title, prints: photos.map((x) => x.caption || '') }, fontsReady)
      : room >= 4
        ? paginate(e.text, Math.round(room * CPL) - 60, FULL)
        : [[], ...paginate(e.text, FULL, FULL).filter((c) => c.length)]
    chunks.forEach((paras, i) => pages.push({ kind: 'entry', date: e.date, title: e.title, paras, photos: i === 0 ? photos : [], first: i === 0, more: i < chunks.length - 1, scanned: !!e.scanned }))
  }

  // A page per city: where, when, what you saw, and the photos taken while you were there
  m.cities.forEach((c, i) => {
    const there = shots.filter((x) => !used.has(x.id) && x.taken_on && x.taken_on >= c.arrive && x.taken_on <= c.leave).slice(0, 3)
    there.forEach((x) => used.add(x.id))
    if (!c.spots.length && !there.length) return
    pages.push({ kind: 'city', n: i + 1, name: c.name, country: c.country, range: fmtRange(c.arrive, c.leave === c.arrive ? null : c.leave), places: c.spots.map((s) => s.name).slice(0, 9), photos: there })
  })

  // Any photos not shown yet, four to a page
  const left = shots.filter((x) => !used.has(x.id))
  for (let i = 0; i < left.length && i < 16; i += 4) pages.push({ kind: 'photos', heading: i === 0 ? 'More from the trip' : '', photos: left.slice(i, i + 4) })

  const end = m.end_date ?? m.start_date
  pages.push({ kind: 'end', lines: [`${settings.name_a} & ${settings.name_b}`, m.cities.length > 1 ? `${plural(m.cities.length, 'city', 'cities')}, ${plural(daysBetween(m.start_date, end) + 1, 'day')}` : plural(daysBetween(m.start_date, end) + 1, 'day'), mine.length ? `${plural(mine.length, 'journal entry', 'journal entries')}` : '', fmtRange(end, null)].filter(Boolean) })
  return pages
}
