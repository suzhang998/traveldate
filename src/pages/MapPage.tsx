import { useEffect, useMemo, useRef, useState } from 'react'
import { geoCentroid } from 'd3-geo'
import { coverOf, useStore } from '../lib/store'
import { fmtRange, plural } from '../lib/util'
import { isUpcoming, totals } from '../lib/stats'
import { journeyCaption, outboundLegs, whoLabel } from '../lib/journeys'
import type { Who } from '../lib/types'
import { daysUntil } from '../components/trip'
import { WorldMap } from '../components/WorldMap'
import { MomentForm } from '../components/MomentForm'
import { Icon, Link, Photo } from '../components/ui'

export function MapPage() {
  const { moments, media, settings } = useStore()
  const [selected, setSelected] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [draft, setDraft] = useState<[number, number] | null>(null)
  const [form, setForm] = useState(false)

  const t = useMemo(() => totals(moments, media), [moments, media])
  const countries = t.countries.length
  const list = useMemo(() => [...moments].reverse(), [moments])
  const home: [number, number] | null = settings.home_lat != null && settings.home_lng != null ? [settings.home_lng, settings.home_lat] : null

  // "Play our journeys": one trip at a time, planes fly in from wherever each of you started.
  const journeys = useMemo(() => moments.map((m) => ({ m, legs: outboundLegs(m) })).filter((x) => x.legs.length), [moments])
  const [playing, setPlaying] = useState<number | null>(null)
  const [paused, setPaused] = useState(false)
  const [progress, setProgress] = useState(0)
  const [ended, setEnded] = useState(false)
  const elapsed = useRef(0)
  const current = playing != null ? journeys[playing] : null

  useEffect(() => {
    elapsed.current = 0
    setProgress(0)
  }, [playing])

  useEffect(() => {
    if (playing == null || paused || ended) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return setProgress(1)
    const LEAD = 1000 // time for the globe to turn
    const FLY = 3800
    const REST = 2400
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      elapsed.current += Math.min(100, now - last)
      last = now
      setProgress(Math.max(0, Math.min(1, (elapsed.current - LEAD) / FLY)))
      if (elapsed.current > LEAD + FLY + REST) {
        if (playing < journeys.length - 1) setPlaying(playing + 1)
        else setEnded(true)
        return
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, paused, ended, journeys.length])

  const startPlay = (i = 0) => {
    setSelected(null)
    setPicking(false)
    setEnded(false)
    setPaused(false)
    setPlaying(i)
  }
  const stopPlay = () => {
    setPlaying(null)
    setEnded(false)
  }
  const step = (dir: 1 | -1) => {
    if (playing == null) return
    setEnded(false)
    setPlaying(Math.max(0, Math.min(journeys.length - 1, playing + dir)))
  }
  const lookAt = useMemo<[number, number] | null>(() => {
    if (!current) return null
    const c = geoCentroid({ type: 'MultiPoint', coordinates: current.legs.flatMap((l) => [l.from, l.to]) })
    return [c[0], c[1]]
  }, [current])
  const flyers: Who[] = current ? (['a', 'b', 'both'] as Who[]).filter((w) => current.legs.some((l) => l.who === w)) : []

  // Keep the opened row (and its preview) in view inside the list.
  useEffect(() => {
    if (selected) document.getElementById(`place-${selected}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selected])

  const pick = (lng: number, lat: number) => {
    setDraft([lng, lat])
    setForm(true)
  }

  const closeForm = () => {
    setForm(false)
    setDraft(null)
    setPicking(false)
  }

  return (
    <div className="mappage">
      <aside className="map-side">
        <header>
          <h1>Where we have been</h1>
          <p className="muted">
            {moments.length ? `${plural(countries, 'country', 'countries')}, ${plural(t.cities.length, 'city', 'cities')}, ${plural(t.upcoming.length, 'trip')} coming up` : 'No places yet'}
          </p>
          <div className="map-side-actions">
            {picking ? (
              <button type="button" className="btn btn-quiet" onClick={() => setPicking(false)}>
                Cancel
              </button>
            ) : (
              <>
                <button type="button" className="btn" onClick={() => setPicking(true)}>
                  Add a place
                </button>
                <button type="button" className="btn btn-quiet" onClick={() => setForm(true)}>
                  Search instead
                </button>
              </>
            )}
          </div>
          {journeys.length > 0 && (
            <button type="button" className="btn btn-play" onClick={() => (playing == null ? startPlay() : stopPlay())}>
              <Icon name={playing == null ? 'plane' : 'close'} size={16} /> {playing == null ? 'Play our journeys' : 'Stop the journeys'}
            </button>
          )}
          {picking && <p className="picking-note" role="status">Click the map where it happened. Drag to turn the globe first if you need to.</p>}
        </header>

        <ol className="map-list">
          {list.map((m) => {
            const cover = coverOf(m, media)
            const active = m.id === selected
            return (
              <li key={m.id} id={`place-${m.id}`} className={active ? 'is-active' : ''}>
                <button type="button" className="map-row" onClick={() => setSelected(active ? null : m.id)} aria-expanded={active}>
                  <span className={`kind-dot ${m.kind} ${isUpcoming(m) ? 'is-soon' : ''}`} aria-hidden="true" />
                  <span className="map-row-text">
                    <span className="map-row-title">
                      {m.title}
                      {isUpcoming(m) && <span className="soon-tag">in {daysUntil(m.start_date)} days</span>}
                    </span>
                    <span className="map-row-meta">
                      {m.place}, {fmtRange(m.start_date, m.end_date)}
                    </span>
                  </span>
                </button>
                {active && (
                  <div className="map-detail">
                    {cover && <Photo media={cover} print />}
                    {m.story && <p>{m.story.length > 150 ? m.story.slice(0, 150).trimEnd() + '…' : m.story}</p>}
                    <Link to={`moments/${m.id}`} className="btn btn-quiet">
                      Open this trip
                    </Link>
                  </div>
                )}
              </li>
            )
          })}
        </ol>
        <p className="map-legend">
          <span className="kind-dot trip" aria-hidden="true" /> Trip
          <span className="kind-dot celebration" aria-hidden="true" /> Celebration
          <span className="kind-dot trip is-soon" aria-hidden="true" /> Coming up
        </p>
      </aside>

      <div className="map-stage">
        <WorldMap
          moments={moments}
          selectedId={selected}
          onSelect={setSelected}
          picking={picking}
          onPick={pick}
          draft={draft}
          home={home}
          journey={current ? { legs: current.legs, progress } : null}
          lookAt={lookAt}
          names={{ a: settings.name_a, b: settings.name_b }}
        />
        {current && playing != null && (
          <div className="play-card" role="status" aria-live="polite">
            <p className="play-step">
              Journey {playing + 1} of {journeys.length}, {fmtRange(current.m.start_date, current.m.end_date)}
            </p>
            <p className="play-title">{current.m.title}</p>
            <p className="play-caption">{journeyCaption(current.m, current.legs, settings, isUpcoming(current.m))}</p>
            <div className="play-foot">
              <ul className="journey-legend">
                {flyers.map((w) => (
                  <li key={w} className={`who-${w}`}>
                    <span className="journey-swatch" aria-hidden="true" /> {whoLabel(w, settings)}
                  </li>
                ))}
              </ul>
              <div className="play-controls">
                <button type="button" className="icon-btn" onClick={() => step(-1)} disabled={playing === 0} aria-label="Previous journey">
                  <Icon name="left" size={18} />
                </button>
                {ended ? (
                  <button type="button" className="icon-btn" onClick={() => startPlay()} aria-label="Play again">
                    <Icon name="replay" size={18} />
                  </button>
                ) : (
                  <button type="button" className="icon-btn" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Play' : 'Pause'}>
                    <Icon name={paused ? 'play' : 'pause'} size={18} />
                  </button>
                )}
                <button type="button" className="icon-btn" onClick={() => step(1)} disabled={playing === journeys.length - 1} aria-label="Next journey">
                  <Icon name="right" size={18} />
                </button>
                <Link to={`moments/${current.m.id}`} className="chip-btn chip-btn-solid">
                  Open trip
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>

      {form && <MomentForm at={draft} onClose={closeForm} onSaved={(m) => setSelected(m.id)} />}
    </div>
  )
}
