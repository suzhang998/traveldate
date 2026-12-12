import type { Flight, Moment, Settings } from './types'
import { cityOfStay, modeOf } from './cities'
import { flightBooked, rideBooked, stayBooked } from './bookings'
import { whoLabel } from './journeys'
import { addDays, fmtRange, fmtShort, timeOf } from './util'

/**
 * Putting a trip in your calendar.
 *
 * Everything on a trip that has a day becomes a calendar event: the trip itself, each flight,
 * stay and journey, and each place filed under a day. They are written as a standard calendar
 * file (.ics), which Apple Calendar and Outlook open directly and Google Calendar can import,
 * or handed to Google Calendar one at a time as a link. Nothing is sent anywhere by the site.
 *
 * Times are the local times you typed, written without a time zone, so a 18:05 departure shows
 * as 18:05 whatever zone the phone is in. Each event carries its own reminders.
 */

export interface CalEvent {
  /** Stable for the item it came from, so adding it twice updates it and does not double it. */
  key: string
  /** What the calendar knows the event by, when that should outlive the key (a flight keeps its id when its time is corrected). */
  uid?: string
  kind: 'trip' | 'flight' | 'stay' | 'ride' | 'place'
  icon: string
  title: string
  /** When, for people: "Wed 10 Mar 18:05". */
  when: string
  allDay: boolean
  /** YYYY-MM-DD for an all-day event (end is the last day, inclusive), else YYYY-MM-DDTHH:mm. */
  start: string
  end: string
  location: string
  notes: string[]
  /** Reminders, in minutes before the start. For an all-day event the start is midnight, so 900 is 9:00 the day before. */
  remind: number[]
}

const DAY = 24 * 60
/** A local "YYYY-MM-DDTHH:mm" moved by some minutes, staying local. */
function shift(stamp: string, minutes: number): string {
  const d = new Date(`${stamp}:00Z`)
  d.setUTCMinutes(d.getUTCMinutes() + minutes)
  return d.toISOString().slice(0, 16)
}

export const flightKey = (f: Flight) => `f:${f.number}|${f.from}|${f.to}|${f.depart}`

/** Every calendar event of a trip, the trip itself first, then in date order. */
export function tripEvents(m: Moment, settings: Settings): CalEvent[] {
  const end = m.end_date ?? m.start_date
  const where = [...new Set([m.place, m.country].filter(Boolean))].join(', ')
  const out: CalEvent[] = []

  // Flights: your two copies of the same flight are one event.
  const groups = new Map<string, Flight[]>()
  for (const f of m.flights) if (f.depart) groups.set(flightKey(f), [...(groups.get(flightKey(f)) ?? []), f])
  for (const [key, list] of groups) {
    const f = list[0]
    const timed = f.depart.length >= 16
    const who = list.length > 1 && new Set(list.map((x) => x.who)).size > 1 ? `${settings.name_a} & ${settings.name_b}` : whoLabel(f.who, settings)
    const lands = timed && f.arrive.length >= 16 && f.arrive > f.depart ? f.arrive : ''
    out.push({
      key,
      uid: `f-${list.map((x) => x.id).sort()[0]}`,
      kind: 'flight',
      icon: 'plane',
      title: `Flight ${[f.number, `${f.from_city || f.from} to ${f.to_city || f.to}`].filter(Boolean).join(': ')}`,
      when: `${fmtShort(f.depart)}${timed ? ` ${timeOf(f.depart)}` : ''}`,
      allDay: !timed,
      start: timed ? f.depart : f.depart.slice(0, 10),
      // An arrival in another time zone can read as earlier than the departure; then two hours stand in and the real time goes in the notes.
      end: timed ? lands || shift(f.depart, 120) : f.depart.slice(0, 10),
      location: [f.from_city, f.from && `(${f.from})`].filter(Boolean).join(' '),
      notes: [
        `${f.from} to ${f.to}${f.airline ? `, ${f.airline}` : ''}`,
        f.arrive.length >= 16 ? `Arrives ${fmtShort(f.arrive)} ${timeOf(f.arrive)}, local time there` : '',
        `For ${who}`,
        ...list.filter((x) => x.confirmation).map((x) => `Booking reference${list.length > 1 ? ` (${whoLabel(x.who, settings)})` : ''}: ${x.confirmation}`).filter((v, i, a) => a.indexOf(v) === i),
        list.every(flightBooked) ? '' : 'Not booked yet',
      ].filter(Boolean),
      remind: timed ? [DAY, 180] : [900],
    })
  }

  for (const s of m.stays) {
    if (!s.check_in) continue
    const city = cityOfStay(m, s)?.name || s.city
    out.push({
      key: `s:${s.id}`,
      kind: 'stay',
      icon: 'bed',
      title: `Stay: ${s.name}`,
      when: `${fmtShort(s.check_in)} to ${fmtShort(s.check_out || s.check_in)}`,
      allDay: true,
      start: s.check_in,
      end: s.check_out && s.check_out > s.check_in ? s.check_out : s.check_in,
      location: [s.name, city].filter(Boolean).join(', '),
      notes: [`Check-in ${fmtShort(s.check_in)}, check-out ${fmtShort(s.check_out || s.check_in)}`, s.confirmation ? `Booking reference: ${s.confirmation}` : '', s.booked_via ? `Booked with ${s.booked_via}` : '', s.note, stayBooked(s) ? '' : 'Not booked yet'].filter(Boolean),
      remind: [900],
    })
  }

  m.cities.forEach((c, i) => {
    for (const t of c.transports) {
      const day = t.depart.slice(0, 10) || c.arrive
      const timed = t.depart.length >= 16
      const mode = modeOf(t.mode)
      const from = t.from_name || m.cities[i - 1]?.name || 'Somewhere'
      out.push({
        key: `r:${t.id}`,
        kind: 'ride',
        icon: mode.icon,
        title: `${mode.label}: ${from} to ${c.name}`,
        when: `${fmtShort(day)}${timed ? ` ${timeOf(t.depart)}` : ''}`,
        allDay: !timed,
        start: timed ? t.depart : day,
        end: timed ? (t.arrive.length >= 16 && t.arrive > t.depart ? t.arrive : shift(t.depart, 60)) : day,
        location: from,
        notes: [[t.operator, t.number].filter(Boolean).join(' '), t.seat ? `Seat ${t.seat}` : '', t.confirmation ? `Booking reference: ${t.confirmation}` : '', t.note, rideBooked(t) ? '' : 'Not booked yet'].filter(Boolean),
        remind: timed ? [120] : [900],
      })
    }
    for (const s of c.spots) {
      if (!s.day) continue // a place for "any day" has no date to put in a calendar
      out.push({
        key: `p:${s.id}`,
        kind: 'place',
        icon: s.book ? 'ticket' : 'pin',
        title: s.name,
        when: fmtShort(s.day),
        allDay: true,
        start: s.day,
        end: s.day,
        location: [s.name, c.name, c.country].filter(Boolean).join(', '),
        notes: [s.note, s.book === 'needed' ? 'Needs booking, not booked yet' : s.book === 'booked' ? 'Booked' : ''].filter(Boolean),
        remind: [360], // 18:00 the evening before
      })
    }
  })

  out.sort((a, b) => a.start.localeCompare(b.start))
  return [
    {
      key: 'trip',
      kind: 'trip',
      icon: 'globe',
      title: m.title,
      when: fmtRange(m.start_date, m.end_date),
      allDay: true,
      start: m.start_date,
      end,
      location: where,
      notes: [m.cities.length > 1 ? m.cities.map((c) => c.name).join(', ') : '', m.story].filter(Boolean),
      remind: [6 * DAY + 900, 900], // 9:00 a week before and 9:00 the day before
    },
    ...out,
  ]
}

/* ───────── The calendar file ───────── */

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1')
const compact = (stamp: string) => stamp.replace(/[-:]/g, '') + (stamp.length === 16 ? '00' : '')

/** Lines are at most 75 bytes; a longer one continues on the next line after a space. */
function fold(line: string): string {
  const enc = new TextEncoder()
  if (enc.encode(line).length <= 75) return line
  const parts: string[] = []
  let cur = ''
  let size = 0
  for (const ch of line) {
    const n = enc.encode(ch).length
    if (size + n > (parts.length ? 74 : 75)) {
      parts.push(cur)
      cur = ''
      size = 0
    }
    cur += ch
    size += n
  }
  parts.push(cur)
  return parts.join('\r\n ')
}

const duration = (minutes: number) => {
  const d = Math.floor(minutes / DAY)
  const h = Math.floor((minutes % DAY) / 60)
  const mi = minutes % 60
  return `-P${d ? `${d}D` : ''}${h || mi ? `T${h ? `${h}H` : ''}${mi ? `${mi}M` : ''}` : ''}`
}

/** One or more events as the text of a .ics file. `tripId` keeps event ids apart between trips. */
export function toIcs(events: CalEvent[], tripId: string, now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Saura and Sabrina//Trips//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH']
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${`${tripId}-${e.uid ?? e.key}`.replace(/[^A-Za-z0-9-]/g, '-')}@traveldate`, `DTSTAMP:${stamp}`)
    // An all-day event ends on the day after its last day.
    if (e.allDay) lines.push(`DTSTART;VALUE=DATE:${compact(e.start)}`, `DTEND;VALUE=DATE:${compact(addDays(e.end, 1))}`)
    else lines.push(`DTSTART:${compact(e.start)}`, `DTEND:${compact(e.end)}`)
    lines.push(`SUMMARY:${esc(e.title)}`)
    if (e.location) lines.push(`LOCATION:${esc(e.location)}`)
    if (e.notes.length) lines.push(`DESCRIPTION:${esc(e.notes.join('\n'))}`)
    if (e.allDay) lines.push('TRANSP:TRANSPARENT')
    for (const m of e.remind) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)}`, `TRIGGER:${duration(m)}`, 'END:VALARM')
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}

/** Google Calendar's "new event" page with this one event filled in. Google adds its own default reminder. */
export function googleLink(e: CalEvent): string {
  const dates = e.allDay ? `${compact(e.start)}/${compact(addDays(e.end, 1))}` : `${compact(e.start)}/${compact(e.end)}`
  const q = new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates, details: e.notes.join('\n'), location: e.location })
  return `https://calendar.google.com/calendar/render?${q.toString()}`
}

interface SaveHost {
  use?: (name: string) => Promise<{ save(req: { filename: string; data: string }): Promise<unknown> } | null>
}

/**
 * Hands a calendar file to the device: iPhones and iPads open it in Calendar, everything else
 * downloads it. Inside the chat's demo preview a page cannot download by itself, so the file is
 * handed to the preview's own save prompt instead. Answers false when the file could not be
 * offered at all, so the caller can say so.
 */
export async function openIcs(name: string, ics: string): Promise<boolean> {
  const filename = `${name.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'trip'}.ics`
  const host = (window as unknown as { claude?: SaveHost }).claude
  if (host?.use) {
    try {
      const downloads = await Promise.race([host.use('downloads'), new Promise<null>((r) => window.setTimeout(() => r(null), 5000))])
      if (!downloads) return false
      await downloads.save({ filename, data: ics })
      return true
    } catch (e) {
      // Saying no to the prompt is an answer, not a failure.
      return (e as { code?: string })?.code === 'declined'
    }
  }
  const apple = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const a = document.createElement('a')
  const url = apple ? `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}` : URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }))
  a.href = url
  if (!apple) a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  if (!apple) window.setTimeout(() => URL.revokeObjectURL(url), 4000)
  return true
}

/** What the reminders are, in words, for the sheet. */
export const REMINDERS = 'Reminders are included: flights a day and 3 hours before, trains and buses 2 hours before, stays and the trip at 9:00 the day before, planned places the evening before.'
