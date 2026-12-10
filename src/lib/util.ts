export const uid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36)

export const nowIso = () => new Date().toISOString()

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const monthName = (i: number) => MONTHS[i]

/** Parse YYYY-MM-DD as a local date (avoids the UTC off-by-one). */
export function parseDate(d: string): Date {
  const [y, m, day] = d.slice(0, 10).split('-').map(Number)
  return new Date(y, (m || 1) - 1, day || 1)
}

export function toDateStr(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export const yearOf = (d: string) => Number(d.slice(0, 4))

export function fmtDate(d: string | null | undefined): string {
  if (!d) return ''
  const dt = parseDate(d)
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`
}

export function fmtRange(start: string, end: string | null): string {
  if (!end || end === start) return fmtDate(start)
  const a = parseDate(start)
  const b = parseDate(end)
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth())
    return `${a.getDate()} to ${b.getDate()} ${MONTHS[a.getMonth()]} ${a.getFullYear()}`
  if (a.getFullYear() === b.getFullYear())
    return `${a.getDate()} ${MONTHS[a.getMonth()]} to ${b.getDate()} ${MONTHS[b.getMonth()]} ${a.getFullYear()}`
  return `${fmtDate(start)} to ${fmtDate(end)}`
}

/** The stamp a point-and-shoot burns into the corner of a print: '26 12 09 */
export function filmStamp(d: string | null | undefined): string {
  if (!d) return ''
  const [y, m, day] = d.slice(0, 10).split('-')
  return `'${y.slice(2)} ${m} ${day}`
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86400000)
}

export function plural(n: number, one: string, many = one + 's'): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`
}

export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export const todayStr = () => toDateStr(new Date())

/** "Sat 14 Feb" from a date or a local date-time string. */
export function fmtShort(d: string | null | undefined): string {
  if (!d) return ''
  const dt = parseDate(d)
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  return `${days[dt.getDay()]} ${dt.getDate()} ${monthName(dt.getMonth()).slice(0, 3)}`
}

/** "14:35" from YYYY-MM-DDTHH:mm, or '' when no time was given. */
export const timeOf = (dt: string | null | undefined) => (dt && dt.length >= 16 ? dt.slice(11, 16) : '')

export function addDays(d: string, n: number): string {
  const dt = parseDate(d)
  dt.setDate(dt.getDate() + n)
  return toDateStr(dt)
}

/** Puts a distance next to the Earth's circumference (40,075 km). */
export function aroundTheEarth(km: number): string {
  const laps = km / 40075
  if (laps < 0.95) return `That is ${Math.max(1, Math.round(laps * 100))}% of the way around the Earth.`
  if (laps < 1.15) return 'That is once around the Earth.'
  return `That is ${laps.toFixed(1)} times around the Earth.`
}
