import type { CityStop, Flight, Moment, Settings, Spot, Stay, Transport } from './types'
import type { ColorName } from './colors'
import { cityOfStay, modeOf } from './cities'
import { flightKm } from './stats'
import { whoLabel } from './journeys'
import type { DayWeather, WeatherKind } from './weather'
import { describe } from './weather'
import { timeOf } from './util'

/** One thing that moves you on a given day. */
export interface DayJourney {
  icon: string
  label: string
  depart: string // HH:mm or ''
  minutes: number | null
  flight: boolean
  ref: string
}

/** Everything known about one day of a trip, before any advice is drawn from it. */
export interface DayBrief {
  date: string
  wake: CityStop // where the day starts
  sleep: CityStop // where it ends
  moving: boolean
  first: boolean
  last: boolean
  journeys: DayJourney[]
  checkOut: Stay[]
  checkIn: Stay[]
  staying: Stay | null
  planned: Spot[] // the places filed under this day
  todo: Spot[] // otherwise, a few still on the list in this city
}

export interface Tip {
  icon: string
  text: string
  color: ColorName
}

function minutesBetween(depart: string, arrive: string): number | null {
  if (depart.length < 16 || arrive.length < 16) return null
  const m = Math.round((+new Date(arrive) - +new Date(depart)) / 60000)
  return m > 0 && m < 60 * 30 ? m : null
}

/** Flight times are local at each end, so the length is worked out from the distance instead. */
const flightMinutes = (f: Flight): number | null => {
  const km = flightKm(f)
  return km > 0 ? Math.round((km / 830) * 60 + 35) : null
}

export const spell = (minutes: number): string => {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h ? (m >= 5 ? `${h} h ${m} min` : `${h} h`) : `${m} min`
}

export function briefFor(m: Moment, date: string, settings: Settings): DayBrief {
  const end = m.end_date ?? m.start_date
  const cities = m.cities
  const wake = [...cities].reverse().find((c) => c.arrive < date && date <= c.leave) ?? cities.find((c) => c.arrive <= date && date <= c.leave) ?? cities[0]
  const sleep = cities.find((c) => c.arrive <= date && date < c.leave) ?? [...cities].reverse().find((c) => c.arrive <= date && date <= c.leave) ?? cities[cities.length - 1]

  const journeys: DayJourney[] = []
  const seen = new Set<string>()
  for (const f of m.flights) {
    if (f.depart.slice(0, 10) !== date) continue
    // Each of you has your own copy of a shared flight; the day only needs it once.
    const key = `${f.number}|${f.from}|${f.to}|${f.depart}`
    const twin = m.flights.some((x) => x !== f && x.who !== f.who && `${x.number}|${x.from}|${x.to}|${x.depart}` === key)
    if (seen.has(key)) continue
    seen.add(key)
    journeys.push({
      icon: 'plane',
      label: `${twin ? `${settings.name_a} & ${settings.name_b}` : whoLabel(f.who, settings)}: flight ${f.from} to ${f.to}`,
      depart: timeOf(f.depart),
      minutes: flightMinutes(f),
      flight: true,
      ref: f.confirmation,
    })
  }
  for (const c of cities) {
    for (const t of c.transports as Transport[]) {
      const onDay = t.depart ? t.depart.slice(0, 10) === date : c.arrive === date && c !== cities[0]
      if (!onDay) continue
      const mode = modeOf(t.mode)
      journeys.push({
        icon: mode.icon,
        label: `${mode.label} from ${t.from_name || 'somewhere'} to ${c.name}`,
        depart: timeOf(t.depart),
        minutes: minutesBetween(t.depart, t.arrive),
        flight: t.mode === 'flight',
        ref: t.confirmation,
      })
    }
  }
  journeys.sort((a, b) => (a.depart || '99').localeCompare(b.depart || '99'))

  return {
    date,
    wake,
    sleep,
    moving: wake.id !== sleep.id,
    first: date === m.start_date,
    last: date === end && end !== m.start_date,
    journeys,
    checkOut: m.stays.filter((s) => s.check_out === date && s.check_out !== s.check_in),
    checkIn: m.stays.filter((s) => s.check_in === date),
    staying: m.stays.find((s) => s.check_in <= date && date < s.check_out && cityOfStay(m, s).id === sleep.id) ?? null,
    planned: cities.flatMap((c) => c.spots.filter((s) => s.day === date)),
    todo: sleep.spots.filter((s) => !s.done && !s.day).slice(0, 3),
  }
}

/** What to put on, from the day's high and low and what is falling from the sky. */
export function wearTips(w: DayWeather | null, kind: WeatherKind | null): Tip[] {
  if (!w || w.hi == null || w.lo == null) return [{ icon: 'shirt', text: 'No weather for this day yet. Pack layers so you can adapt.', color: 'violet' }]
  const hi = Math.round(w.hi)
  const lo = Math.round(w.lo)
  const sky = describe(w.code).sky
  // Rain is a chance in % for forecasts and samples, and millimetres that fell for past days.
  const chance = kind === 'forecast' || kind === 'sample'
  const wet = sky === 'rain' || sky === 'storm' || (sky !== 'snow' && (chance ? (w.rain ?? 0) >= 50 : (w.rain ?? 0) >= 2))
  const tips: Tip[] = []

  if (hi >= 28) tips.push({ icon: 'shirt', text: `Hot, up to ${hi}°: light, loose clothes, a hat and sunscreen.`, color: 'tangerine' })
  else if (hi >= 20) tips.push({ icon: 'shirt', text: `Warm, around ${hi}°: T-shirt weather.`, color: 'sun' })
  else if (hi >= 12) tips.push({ icon: 'shirt', text: `Mild, around ${hi}°: long sleeves and a light jacket.`, color: 'jade' })
  else if (hi >= 5) tips.push({ icon: 'shirt', text: `Cool, only ${hi}°: a warm jacket over a sweater.`, color: 'azure' })
  else if (hi >= -3) tips.push({ icon: 'shirt', text: `Cold, about ${hi}°: winter coat, hat and gloves.`, color: 'azure' })
  else tips.push({ icon: 'shirt', text: `Freezing, ${hi}° at best: heavy coat, thermal layers, hat, gloves and a scarf.`, color: 'violet' })

  if (hi - lo >= 11 && hi >= 12) tips.push({ icon: 'clock', text: `It drops to ${lo}° later, so carry an extra layer for the evening.`, color: 'violet' })
  else if (lo <= 0 && hi > 4) tips.push({ icon: 'clock', text: `Below freezing early and late (${lo}°): keep the hat and gloves handy.`, color: 'violet' })

  if (sky === 'snow') tips.push({ icon: 'snow', text: 'Snow: waterproof shoes or boots with grip, and warm socks.', color: 'azure' })
  else if (sky === 'storm') tips.push({ icon: 'umbrella', text: 'Thunderstorms: a proper waterproof jacket. An umbrella won’t be enough.', color: 'azure' })
  else if (wet) tips.push({ icon: 'umbrella', text: kind === 'forecast' && w.rain != null ? `Rain likely (${Math.round(w.rain)}%): waterproof jacket or umbrella, and shoes that can get wet.` : 'Rain: waterproof jacket or umbrella, and shoes that can get wet.', color: 'azure' })
  else if ((sky === 'sun' || sky === 'partly') && hi >= 18) tips.push({ icon: 'sun', text: 'Sunny: sunglasses and sunscreen.', color: 'sun' })

  const wind = w.wind ?? 0
  if (wind >= 50) tips.push({ icon: 'wind', text: `Very windy (gusting to about ${Math.round(wind)} km/h): a windproof shell with a hood. Leave the umbrella.`, color: 'azure' })
  else if (wind >= 30) tips.push({ icon: 'wind', text: `Breezy, up to ${Math.round(wind)} km/h: a windproof layer makes it feel a lot warmer.`, color: 'azure' })
  if (w.feels != null && w.feels <= lo - 4 && wind < 30) tips.push({ icon: 'clock', text: `It will feel like ${Math.round(w.feels)}° at its coldest, so dress for that.`, color: 'violet' })
  if ((w.uv ?? 0) >= 6 && !tips.some((t) => t.icon === 'sun') && hi < 28) tips.push({ icon: 'sun', text: `Strong sun (UV ${Math.round(w.uv!)}): sunscreen and a hat, even if it feels cool.`, color: 'sun' })

  return tips
}

/**
 * The two wear tips that matter most: what to put on, and the one thing the sky adds to that
 * (snow, rain, wind or strong sun, else the cold of the evening).
 */
export function keyWear(tips: Tip[]): Tip[] {
  const extra = ['snow', 'umbrella', 'wind', 'sun', 'clock'].map((icon) => tips.slice(1).find((t) => t.icon === icon)).find(Boolean)
  return [tips[0], ...(extra ? [extra] : [])].filter(Boolean)
}

/**
 * What must not be forgotten on this day, and nothing else: times that cannot be missed, beds
 * to check out of or into, luggage when you change city, booking references, and food only for
 * a long ride. Four lines at most, most pressing first. An ordinary day in one city has none.
 */
export function carryTips(b: DayBrief): Tip[] {
  const tips: Tip[] = []
  const longest = b.journeys.reduce<DayJourney | null>((best, j) => ((j.minutes ?? 0) > (best?.minutes ?? 0) ? j : best), null)
  const flights = b.journeys.filter((j) => j.flight)
  const early = b.journeys.find((j) => !j.flight && j.depart >= '04:00' && j.depart < '08:00')
  const overMeal = b.journeys.find((j) => j.depart && j.minutes && ((j.depart <= '12:30' && addMinutes(j.depart, j.minutes) >= '13:00') || (j.depart <= '19:00' && addMinutes(j.depart, j.minutes) >= '19:30')))
  const what = (j: DayJourney) => j.label.split(':').pop()!.trim().replace(/^[A-Z]/, (c) => c.toLowerCase())

  // Times that cannot be missed
  for (const f of flights) if (f.depart) tips.push({ icon: 'plane', text: `Airport by ${addMinutes(f.depart, -150)}${f.depart < '02:30' ? ' the evening before' : ''} for the ${f.depart} flight.`, color: 'azure' })
  if (early) tips.push({ icon: 'clock', text: `Early start: the ${what(early)} leaves at ${early.depart}.`, color: 'pink' })

  // Beds
  for (const s of b.checkOut) tips.push({ icon: 'bed', text: `Check out of ${s.name}.`, color: 'violet' })
  for (const s of b.checkIn) tips.push({ icon: 'bed', text: `Check in at ${s.name}${s.confirmation && s.confirmation !== 'SAMPLE' ? ` (ref ${s.confirmation})` : ''}.`, color: 'violet' })

  // Luggage, only on a day you change places
  if (b.moving) tips.push({ icon: 'bag', text: `Take all your luggage: ${b.wake.name} to ${b.sleep.name} today.`, color: 'violet' })
  else if (flights.length || b.last) tips.push({ icon: 'bag', text: b.last ? 'Take all your luggage: it is the journey home.' : 'Take all your luggage: you fly today.', color: 'violet' })

  // Booking references
  const refs = [...new Set(b.journeys.filter((j) => j.ref && j.ref !== 'SAMPLE').map((j) => j.ref))]
  if (refs.length) tips.push({ icon: 'ticket', text: `Booking ${refs.length === 1 ? 'ref' : 'refs'}: ${refs.join(', ')}.`, color: 'pink' })

  // Food, only when the ride is long or runs across a meal
  if (longest?.minutes && !longest.flight && (longest.minutes >= 150 || overMeal)) tips.push({ icon: 'food', text: `${spell(longest.minutes)} of travel${overMeal ? ' across a mealtime' : ''}: pack food and water.`, color: 'tangerine' })

  // Gaps in the plan that will bite today
  if (b.moving && !b.journeys.length) tips.push({ icon: 'clock', text: `No ticket from ${b.wake.name} to ${b.sleep.name} is in the plan yet.`, color: 'pink' })
  else if (b.journeys.some((j) => !j.depart)) tips.push({ icon: 'clock', text: 'A journey today has no time set. Check the timetable.', color: 'pink' })

  return tips.slice(0, 4)
}

function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number)
  const total = (((h * 60 + m + minutes) % 1440) + 1440) % 1440
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}
