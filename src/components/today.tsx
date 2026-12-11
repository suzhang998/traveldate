import { useEffect, useMemo, useState } from 'react'
import type { Moment } from '../lib/types'
import { useStore } from '../lib/store'
import { briefFor, carryTips, spell, wearTips, type Tip } from '../lib/advice'
import { describe, getWeather, sampleWeather, type DayWeather, type WeatherKind } from '../lib/weather'
import { addDays, daysBetween, fmtShort, todayStr } from '../lib/util'
import { SkyIcon } from './planner'
import { Icon, Link } from './ui'

const BASIS: Record<WeatherKind, string> = {
  forecast: 'Forecast',
  actual: 'Recorded weather',
  typical: 'Going by this date last year',
  sample: 'Sample weather (the preview cannot reach the forecast)',
}

/** The trip that is under way today, or failing that the next one coming up. */
export function tripInFocus(moments: Moment[]): { trip: Moment; active: boolean } | null {
  const today = todayStr()
  const active = moments.find((m) => m.start_date <= today && today <= (m.end_date ?? m.start_date))
  if (active) return { trip: active, active: true }
  const next = moments.filter((m) => m.start_date > today).sort((a, b) => a.start_date.localeCompare(b.start_date))[0]
  return next ? { trip: next, active: false } : null
}

function TipList({ title, tips }: { title: string; tips: Tip[] }) {
  return (
    <div className="today-col">
      <h3>{title}</h3>
      <ul className="tips">
        {tips.map((t, i) => (
          <li key={i} className={`c-${t.color}`}>
            <span className="tip-icon" aria-hidden="true">
              <Icon name={t.icon} size={18} />
            </span>
            <span>{t.text}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * The day's brief: where you are, what moves you, what the weather is doing,
 * and from those what to wear and what not to forget. During a trip it shows today;
 * before one it previews the first day, and the arrows step through the rest.
 */
export function TodayWidget({ show }: { show: 'active' | 'preview' }) {
  const { moments, settings, mode } = useStore()
  const focus = useMemo(() => tripInFocus(moments), [moments])
  const [step, setStep] = useState(0)
  const [weather, setWeather] = useState<{ day: DayWeather | null; kind: WeatherKind | null; loading: boolean }>({ day: null, kind: null, loading: true })

  const trip = focus?.trip
  const today = todayStr()
  const length = trip ? daysBetween(trip.start_date, trip.end_date ?? trip.start_date) + 1 : 1
  const base = trip && focus?.active ? daysBetween(trip.start_date, today) : 0
  const index = Math.max(0, Math.min(length - 1, base + step))
  const date = trip ? addDays(trip.start_date, index) : today
  const brief = useMemo(() => (trip ? briefFor(trip, date, settings) : null), [trip, date, settings])
  const lat = brief?.sleep.lat
  const lng = brief?.sleep.lng

  useEffect(() => setStep(0), [trip?.id])

  useEffect(() => {
    if (lat == null || lng == null) return
    let live = true
    setWeather((w) => ({ ...w, loading: true }))
    getWeather(lat, lng, date, date)
      .then((w) => live && setWeather({ day: w.days[0] ?? null, kind: w.kind, loading: false }))
      .catch(() => {
        if (!live) return
        if (mode === 'demo') {
          const w = sampleWeather(lat, lng, date, date)
          setWeather({ day: w.days[0] ?? null, kind: 'sample', loading: false })
        } else setWeather({ day: null, kind: null, loading: false })
      })
    return () => {
      live = false
    }
  }, [lat, lng, date, mode])

  if (!trip || !brief || !focus || (show === 'active') !== focus.active) return null

  const isToday = date === today
  const where = brief.moving ? `${brief.wake.name} to ${brief.sleep.name}` : brief.sleep.name
  const title = isToday ? `Today: ${where}` : `Day ${index + 1}: ${where}`
  const sky = weather.day ? describe(weather.day.code) : null
  const ahead = daysBetween(today, date)

  return (
    <section className={`w w-today ${focus.active ? 'is-active' : ''}`} aria-label="The day's brief">
      <header className="today-head">
        <div>
          <p className="w-label">
            {trip.title}
            {!isToday && ahead > 0 && <span className="today-ahead"> · in {ahead} {ahead === 1 ? 'day' : 'days'}</span>}
          </p>
          <h2>{title}</h2>
        </div>
        <div className="today-step">
          <button type="button" className="icon-btn" onClick={() => setStep((s) => s - 1)} disabled={index === 0} aria-label="Previous day">
            <Icon name="left" size={18} />
          </button>
          <span className="today-date">
            {fmtShort(date)}
            <small>
              day {index + 1} of {length}
            </small>
          </span>
          <button type="button" className="icon-btn" onClick={() => setStep((s) => s + 1)} disabled={index === length - 1} aria-label="Next day">
            <Icon name="right" size={18} />
          </button>
          <Link to={`moments/${trip.id}/${brief.sleep.id}`} className="chip-btn chip-btn-solid">
            Open the plan
          </Link>
        </div>
      </header>

      <div className="today-body">
        <div className="today-col today-day">
          <h3>The day</h3>
          {weather.loading ? (
            <p className="today-weather-note" aria-busy="true">Checking the weather</p>
          ) : weather.day && sky ? (
            <div className="today-weather">
              <SkyIcon sky={sky.sky} />
              <p className="today-temp">
                {weather.day.hi != null ? `${Math.round(weather.day.hi)}°` : ''}
                <span>{weather.day.lo != null ? `${Math.round(weather.day.lo)}°` : ''}</span>
              </p>
              <p className="today-sky">
                {sky.label} in {brief.sleep.name}
                <small>{[weather.day.wind != null ? `wind ${Math.round(weather.day.wind)} km/h` : '', weather.day.uv != null ? `UV ${Math.round(weather.day.uv)}` : ''].filter(Boolean).join(', ')}</small>
                <small>{weather.kind ? BASIS[weather.kind] : ''}</small>
              </p>
            </div>
          ) : (
            <p className="today-weather-note">No weather available for this day.</p>
          )}
          <ul className="today-journeys">
            {brief.journeys.length === 0 && <li className="is-none">No journeys on this day.</li>}
            {brief.journeys.map((j, i) => (
              <li key={i}>
                <span className="tip-icon" aria-hidden="true">
                  <Icon name={j.icon} size={18} />
                </span>
                <span>
                  {j.label}
                  <small>{[j.depart || 'time not set', j.minutes ? `${j.flight ? 'about ' : ''}${spell(j.minutes)}` : ''].filter(Boolean).join(', ')}</small>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <TipList title="What to wear" tips={wearTips(weather.loading ? null : weather.day, weather.kind)} />
        <TipList title="Don’t forget" tips={carryTips(brief, weather.day)} />
      </div>
    </section>
  )
}
