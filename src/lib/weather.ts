import { addDays, hashStr, mulberry32, todayStr } from './util'

/**
 * Daily weather for a place and a range of dates, from Open-Meteo (free, no key).
 * - dates within the next 16 days: the forecast
 * - dates already past: what the weather actually was
 * - dates further ahead: the same dates last year, as a guide
 */

export interface DayWeather {
  date: string
  code: number | null // WMO weather code
  hi: number | null
  lo: number | null
  rain: number | null // chance of rain in % (forecast) or mm that fell (past)
  wind: number | null // strongest wind of the day, km/h
  uv: number | null // highest UV index (forecasts only)
  feels: number | null // coldest feels-like temperature
}

export type WeatherKind = 'forecast' | 'actual' | 'typical' | 'sample'

export interface Weather {
  kind: WeatherKind
  days: DayWeather[]
  /** True when the trip runs past the end of the forecast. */
  partial: boolean
}

// Open-Meteo, free and keyless.
// Wind, UV and feels-like feed the day's brief on the dashboard.
const FORECAST_VARS = 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,uv_index_max,apparent_temperature_min'
const PAST_VARS = 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max,apparent_temperature_min'
const FORECAST_DAYS = 16
const MAX_DAYS = 16
const cache = new Map<string, Promise<Weather>>()

async function daily(host: string, path: string, lat: number, lng: number, start: string, end: string, vars: string): Promise<DayWeather[]> {
  const url = `https://${host}/v1/${path}?latitude=${lat.toFixed(3)}&longitude=${lng.toFixed(3)}&start_date=${start}&end_date=${end}&daily=${vars}&timezone=auto`
  let res = await fetch(url)
  // If the service ever refuses one of the extra readings, fall back to the four basics instead of showing no weather.
  if (res.status === 400 && vars.split(',').length > 4) res = await fetch(url.replace(vars, vars.split(',').slice(0, 4).join(',')))
  if (!res.ok) throw new Error(`Weather service answered ${res.status}`)
  const d = (await res.json())?.daily
  if (!d?.time?.length) throw new Error('No weather for those dates')
  return (d.time as string[]).map((date, i) => ({
    date,
    code: d.weather_code?.[i] ?? null,
    hi: d.temperature_2m_max?.[i] ?? null,
    lo: d.temperature_2m_min?.[i] ?? null,
    rain: d.precipitation_probability_max?.[i] ?? d.precipitation_sum?.[i] ?? null,
    wind: d.wind_speed_10m_max?.[i] ?? null,
    uv: d.uv_index_max?.[i] ?? null,
    feels: d.apparent_temperature_min?.[i] ?? null,
  }))
}

async function load(lat: number, lng: number, start: string, end: string): Promise<Weather> {
  const today = todayStr()
  const horizon = addDays(today, FORECAST_DAYS - 1)
  if (addDays(start, MAX_DAYS - 1) < end) end = addDays(start, MAX_DAYS - 1)

  if (end < today) {
    // The archive runs a few days behind, so very recent dates come from the forecast service's own history.
    const recent = start >= addDays(today, -80)
    const days = recent
      ? await daily('api.open-meteo.com', 'forecast', lat, lng, start, end, PAST_VARS)
      : await daily('archive-api.open-meteo.com', 'archive', lat, lng, start, end, PAST_VARS)
    return { kind: 'actual', days, partial: false }
  }
  if (start <= horizon) {
    const from = start < today ? today : start
    const to = end > horizon ? horizon : end
    const days = await daily('api.open-meteo.com', 'forecast', lat, lng, from, to, FORECAST_VARS)
    return { kind: 'forecast', days, partial: end > horizon }
  }
  // Too far ahead: show the same dates from the most recent year that is fully in the archive.
  let back = 1
  while (addYears(end, -back) > addDays(today, -7)) back++
  const past = await daily('archive-api.open-meteo.com', 'archive', lat, lng, addYears(start, -back), addYears(end, -back), PAST_VARS)
  return { kind: 'typical', days: past.map((d) => ({ ...d, date: addYears(d.date, back) })), partial: false }
}

function addYears(date: string, n: number): string {
  const y = Number(date.slice(0, 4)) + n
  const rest = date.slice(4) === '-02-29' ? '-02-28' : date.slice(4)
  return `${y}${rest}`
}

/** Made-up but plausible weather, used only in demo mode when the weather service can't be reached. */
export function sampleWeather(lat: number, lng: number, start: string, end: string): Weather {
  const rand = mulberry32(hashStr(`${lat.toFixed(1)},${lng.toFixed(1)},${start}`))
  const days: DayWeather[] = []
  const month = Number(start.slice(5, 7))
  const season = Math.cos(((month - (lat >= 0 ? 7 : 1)) / 12) * 2 * Math.PI) // 1 in midsummer, -1 in midwinter
  const base = 27 - Math.abs(lat) * 0.42 + season * (6 + Math.abs(lat) * 0.18)
  const codes = base < 1 ? [71, 3, 73, 2, 71, 1] : [0, 1, 2, 3, 61, 2, 80, 1]
  for (let d = start, i = 0; d <= end && i < MAX_DAYS; d = addDays(d, 1), i++) {
    const hi = Math.round(base + (rand() - 0.5) * 6)
    const code = codes[Math.floor(rand() * codes.length)]
    days.push({ date: d, code, hi, lo: hi - 5 - Math.round(rand() * 4), rain: code >= 51 ? 40 + Math.round(rand() * 50) : Math.round(rand() * 25), wind: 8 + Math.round(rand() * 22), uv: null, feels: null })
  }
  return { kind: 'sample', days, partial: false }
}

export function getWeather(lat: number, lng: number, start: string, end: string): Promise<Weather> {
  const key = `${lat.toFixed(2)},${lng.toFixed(2)},${start},${end},${todayStr()}`
  let hit = cache.get(key)
  if (!hit) {
    hit = load(lat, lng, start, end)
    cache.set(key, hit)
    hit.catch(() => cache.delete(key))
  }
  return hit
}

export type Sky = 'sun' | 'partly' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm'

/** WMO weather codes in plain words. */
export function describe(code: number | null): { sky: Sky; label: string } {
  if (code == null) return { sky: 'cloud', label: 'No reading' }
  if (code === 0) return { sky: 'sun', label: 'Clear' }
  if (code <= 2) return { sky: 'partly', label: code === 1 ? 'Mostly clear' : 'Partly cloudy' }
  if (code === 3) return { sky: 'cloud', label: 'Overcast' }
  if (code <= 48) return { sky: 'fog', label: 'Fog' }
  if (code <= 57) return { sky: 'rain', label: 'Drizzle' }
  if (code <= 67) return { sky: 'rain', label: 'Rain' }
  if (code <= 77) return { sky: 'snow', label: 'Snow' }
  if (code <= 82) return { sky: 'rain', label: 'Showers' }
  if (code <= 86) return { sky: 'snow', label: 'Snow showers' }
  return { sky: 'storm', label: 'Thunderstorm' }
}
