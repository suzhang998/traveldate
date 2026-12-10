import type { Settings, SpecialDate } from './types'
import { daysBetween, parseDate, toDateStr, todayStr } from './util'

export interface Upcoming {
  item: SpecialDate
  next: string // the next time it comes round, YYYY-MM-DD
  days: number // 0 means today
  years: number // how many years it will be on that day
  builtIn: boolean // derived from "together since" in Settings
}

function occurrence(date: string, year: number): string {
  const d = parseDate(date)
  // 29 February lands on the 28th in ordinary years.
  const day = d.getMonth() === 1 && d.getDate() === 29 && new Date(year, 1, 29).getMonth() !== 1 ? 28 : d.getDate()
  return toDateStr(new Date(year, d.getMonth(), day))
}

export function nextOccurrence(item: SpecialDate, builtIn = false, today = todayStr()): Upcoming {
  const thisYear = Number(today.slice(0, 4))
  const startYear = Number(item.date.slice(0, 4))
  // A date that has not happened yet counts down to the day itself.
  if (item.date >= today) return { item, next: item.date, days: daysBetween(today, item.date), years: 0, builtIn }
  let next = occurrence(item.date, thisYear)
  if (next < today) next = occurrence(item.date, thisYear + 1)
  return { item, next, days: daysBetween(today, next), years: Number(next.slice(0, 4)) - startYear, builtIn }
}

/** Every date to count down to, soonest first. The anniversary comes from Settings. */
export function upcomingDates(settings: Settings): Upcoming[] {
  const list: Upcoming[] = settings.special_dates.map((d) => nextOccurrence(d))
  if (settings.together_since) {
    list.push(nextOccurrence({ id: 'together', label: 'Our anniversary', date: settings.together_since, kind: 'anniversary' }, true))
  }
  return list.sort((a, b) => a.days - b.days)
}

const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

/** "3rd anniversary", "turning 31", "2 years on". Empty for a date still in the future. */
export function milestone(u: Upcoming): string {
  if (u.years <= 0) return ''
  if (u.item.kind === 'anniversary') return `${ordinal(u.years)} anniversary`
  if (u.item.kind === 'birthday') return `turning ${u.years}`
  return u.years === 1 ? '1 year on' : `${u.years} years on`
}
