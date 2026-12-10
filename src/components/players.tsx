import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Media, Moment, Settings } from '../lib/types'
import type { YearStats } from '../lib/stats'
import { coverOf } from '../lib/store'
import { aroundTheEarth, fmtRange, monthName, plural } from '../lib/util'
import { Icon, Photo } from './ui'

/** Steps through timed scenes. Pausing freezes the clock; changing scene restarts it. */
function useSceneClock(durations: number[], paused: boolean, onDone: () => void, start = 0) {
  const [index, setIndex] = useState(start)
  const [progress, setProgress] = useState(0)
  const elapsed = useRef(0)
  const done = useRef(onDone)
  done.current = onDone

  useEffect(() => {
    elapsed.current = 0
    setProgress(0)
  }, [index])

  useEffect(() => {
    if (paused) return
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      elapsed.current += Math.min(100, now - last)
      last = now
      const p = Math.min(1, elapsed.current / (durations[index] || 1))
      setProgress(p)
      if (p >= 1) {
        if (index < durations.length - 1) setIndex(index + 1)
        else done.current()
        return
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [index, paused, durations])

  const goTo = useCallback((i: number) => setIndex(Math.max(0, Math.min(durations.length - 1, i))), [durations.length])
  return { index, progress, goTo }
}

/* ───────────────────────── Story cards ───────────────────────── */

interface Card {
  key: string
  tone: 'pink' | 'ink' | 'azure' | 'sun' | 'jade' | 'violet' | 'tangerine'
  body: ReactNode
}

function buildCards(s: YearStats, settings: Settings, media: Media[]): Card[] {
  const cards: Card[] = []
  const names = `${settings.name_a} & ${settings.name_b}`
  const photosOnly = s.media.filter((x) => x.kind === 'photo')

  cards.push({
    key: 'intro',
    tone: 'pink',
    body: (
      <>
        <p className="card-small">{names}</p>
        <p className="card-huge">{s.year}</p>
        <p className="card-line">The year, a few cards at a time.</p>
      </>
    ),
  })

  cards.push({
    key: 'count',
    tone: 'sun',
    body: (
      <>
        <p className="card-line">You made room for</p>
        <p className="card-huge">{s.moments.length}</p>
        <p className="card-big">{s.moments.length === 1 ? 'moment' : 'moments'} worth keeping</p>
        <p className="card-line">
          {[s.trips ? plural(s.trips, 'trip') : '', s.celebrations ? plural(s.celebrations, 'celebration') : ''].filter(Boolean).join(' and ')}.
        </p>
      </>
    ),
  })

  if (s.countries.length) {
    cards.push({
      key: 'countries',
      tone: 'tangerine',
      body: (
        <>
          <p className="card-huge">{s.countries.length}</p>
          <p className="card-big">{s.countries.length === 1 ? 'country' : 'countries'}</p>
          <ul className="card-list">
            {s.countries.slice(0, 8).map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          {s.newCountries.length > 0 && (
            <p className="card-line">
              {s.newCountries.length === s.countries.length ? 'Every one of them new to the map.' : `${plural(s.newCountries.length, 'of them was', 'of them were')} new to the map.`}
            </p>
          )}
        </>
      ),
    })
  }

  if (s.distanceKm > 0) {
    cards.push({
      key: 'distance',
      tone: 'azure',
      body: (
        <>
          <p className="card-line">{s.flights ? `On ${plural(s.flights, 'flight')} you covered` : 'Together you covered'}</p>
          <p className="card-huge card-huge-tight">{s.distanceKm.toLocaleString()}</p>
          <p className="card-big">kilometres</p>
          <p className="card-line">
            {aroundTheEarth(s.distanceKm)}
            {s.farthest ? ` Farthest from home: ${s.farthest.moment.place}.` : ''}
          </p>
        </>
      ),
    })
  }

  if (s.busiestMonth) {
    cards.push({
      key: 'month',
      tone: 'jade',
      body: (
        <>
          <p className="card-line">Your busiest month was</p>
          <p className="card-huge card-huge-word">{monthName(s.busiestMonth.month)}</p>
          <p className="card-line">
            {plural(s.busiestMonth.moments, 'moment')}
            {s.busiestMonth.media ? ` and ${plural(s.busiestMonth.media, 'frame')}` : ''}.
          </p>
        </>
      ),
    })
  }

  if (s.mostPhotographed) {
    const cover = coverOf(s.mostPhotographed.moment, media)
    cards.push({
      key: 'most',
      tone: 'sun',
      body: (
        <>
          <p className="card-line">You could not put the camera down in</p>
          {cover && <Photo media={cover} print className="card-photo" />}
          <p className="card-big">{s.mostPhotographed.moment.place}</p>
          <p className="card-line">{plural(s.mostPhotographed.count, 'frame')} from “{s.mostPhotographed.moment.title}”.</p>
        </>
      ),
    })
  }

  if (s.daysAway > 0) {
    cards.push({
      key: 'days',
      tone: 'violet',
      body: (
        <>
          <p className="card-huge">{s.daysAway}</p>
          <p className="card-big">{s.daysAway === 1 ? 'day' : 'days'} somewhere else, together</p>
          <p className="card-line">About {Math.max(1, Math.round((s.daysAway / 365) * 100))}% of the year spent away from home.</p>
        </>
      ),
    })
  }

  if (s.nights > 0 || s.spots > 0) {
    cards.push({
      key: 'stays',
      tone: 'tangerine',
      body: (
        <>
          <p className="card-line">{s.nights > 0 ? 'You woke up somewhere new for' : 'Off the wish list and into the album:'}</p>
          <p className="card-huge">{s.nights > 0 ? s.nights : s.spots}</p>
          <p className="card-big">{s.nights > 0 ? (s.nights === 1 ? 'hotel night' : 'hotel nights') : s.spots === 1 ? 'place visited' : 'places visited'}</p>
          {s.nights > 0 && s.spots > 0 && <p className="card-line">And ticked {plural(s.spots, 'place')} off the list along the way.</p>}
        </>
      ),
    })
  }

  if (photosOnly.length >= 4) {
    const step = Math.max(1, Math.floor(photosOnly.length / 6))
    const picks = photosOnly.filter((_, i) => i % step === 0).slice(0, 6)
    cards.push({
      key: 'frames',
      tone: 'ink',
      body: (
        <>
          <p className="card-line">
            {s.photos ? plural(s.photos, 'photo') : ''}
            {s.photos && s.videos ? ' and ' : ''}
            {s.videos ? plural(s.videos, 'video') : ''}. A few of them:
          </p>
          <div className="card-mosaic">
            {picks.map((x) => (
              <Photo key={x.id} media={x} />
            ))}
          </div>
        </>
      ),
    })
  }

  cards.push({
    key: 'outro',
    tone: 'pink',
    body: (
      <>
        <p className="card-line">That was {s.year}.</p>
        <p className="card-huge card-huge-word">Here is to {s.year + 1}</p>
        <p className="card-small">{names}</p>
      </>
    ),
  })

  return cards
}

export function StoryPlayer({ stats, settings, media, onClose, onFilm }: { stats: YearStats; settings: Settings; media: Media[]; onClose: () => void; onFilm: () => void }) {
  const cards = useMemo(() => buildCards(stats, settings, media), [stats, settings, media])
  const durations = useMemo(() => cards.map(() => 6000), [cards])
  const [paused, setPaused] = useState(false)
  const [ended, setEnded] = useState(false)
  const { index, progress, goTo } = useSceneClock(durations, paused || ended, () => setEnded(true))

  const next = useCallback(() => {
    if (index < cards.length - 1) goTo(index + 1)
    else setEnded(true)
  }, [index, cards.length, goTo])
  const prev = useCallback(() => {
    setEnded(false)
    goTo(index - 1)
  }, [index, goTo])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') next()
      if (e.key === 'ArrowLeft') prev()
      if (e.key === ' ') {
        e.preventDefault()
        setPaused((p) => !p)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [next, prev, onClose])

  const card = cards[index]
  const last = index === cards.length - 1

  return (
    <div className="story" role="dialog" aria-modal="true" aria-label={`${stats.year} in story cards`}>
      <div className={`story-card tone-${card.tone}`}>
        <div className="story-bars" aria-hidden="true">
          {cards.map((c, i) => (
            <span key={c.key}>
              <span style={{ width: `${i < index ? 100 : i === index ? (ended ? 100 : progress * 100) : 0}%` }} />
            </span>
          ))}
        </div>
        <div className="story-top">
          <button type="button" className="icon-btn" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Play' : 'Pause'}>
            <Icon name={paused ? 'play' : 'pause'} size={18} />
          </button>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="story-body" key={card.key}>
          {card.body}
          {last && (
            <div className="story-end">
              <button
                type="button"
                className="btn btn-on-tone"
                onClick={() => {
                  setEnded(false)
                  goTo(0)
                }}
              >
                Play again
              </button>
              <button type="button" className="btn btn-on-tone" onClick={onFilm}>
                Watch the film
              </button>
            </div>
          )}
        </div>
        <button type="button" className="story-tap story-tap-prev" onClick={prev} aria-label="Previous card" disabled={index === 0} />
        <button type="button" className="story-tap story-tap-next" onClick={next} aria-label="Next card" />
      </div>
    </div>
  )
}

/* ───────────────────────── The film ───────────────────────── */

type Scene =
  | { type: 'title' }
  | { type: 'chapter'; moment: Moment; no: number }
  | { type: 'shot'; moment: Moment; media: Media }
  | { type: 'credits' }

const SHOTS_PER_CHAPTER = 6

function buildScenes(s: YearStats): { scenes: Scene[]; durations: number[]; chapterStarts: number[] } {
  const scenes: Scene[] = [{ type: 'title' }]
  const durations = [4500]
  const chapterStarts: number[] = []
  s.moments.forEach((moment, i) => {
    chapterStarts.push(scenes.length)
    scenes.push({ type: 'chapter', moment, no: i + 1 })
    durations.push(3600)
    const own = s.media.filter((x) => x.moment_id === moment.id)
    const step = Math.max(1, Math.ceil(own.length / SHOTS_PER_CHAPTER))
    own
      .filter((_, k) => k % step === 0)
      .slice(0, SHOTS_PER_CHAPTER)
      .forEach((media) => {
        scenes.push({ type: 'shot', moment, media })
        durations.push(media.kind === 'video' ? 12000 : 4600)
      })
  })
  scenes.push({ type: 'credits' })
  durations.push(15000)
  return { scenes, durations, chapterStarts }
}

export function FilmPlayer({ stats, settings, onClose, startChapter = -1 }: { stats: YearStats; settings: Settings; onClose: () => void; startChapter?: number }) {
  const { scenes, durations, chapterStarts } = useMemo(() => buildScenes(stats), [stats])
  const [paused, setPaused] = useState(false)
  const [muted, setMuted] = useState(true)
  const [ended, setEnded] = useState(false)
  const start = startChapter >= 0 ? chapterStarts[startChapter] ?? 0 : 0
  const { index, progress, goTo } = useSceneClock(durations, paused || ended, () => setEnded(true), start)
  const scene = scenes[index]
  const video = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const v = video.current
    if (!v) return
    if (paused) v.pause()
    else v.play().catch(() => {})
  }, [paused, index])

  const jumpChapter = useCallback(
    (dir: 1 | -1) => {
      setEnded(false)
      if (dir === 1) {
        const nextStart = chapterStarts.find((c) => c > index)
        goTo(nextStart ?? scenes.length - 1)
      } else {
        const before = [...chapterStarts].reverse().find((c) => c < index - 1)
        goTo(before ?? 0)
      }
    },
    [chapterStarts, index, goTo, scenes.length],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') {
        setEnded(false)
        goTo(index + 1)
      }
      if (e.key === 'ArrowLeft') {
        setEnded(false)
        goTo(index - 1)
      }
      if (e.key === ' ') {
        e.preventDefault()
        setPaused((p) => !p)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [index, goTo, onClose])

  const total = (index + (ended ? 1 : progress)) / scenes.length
  const names = `${settings.name_a} & ${settings.name_b}`

  let stage: ReactNode
  if (scene.type === 'title') {
    stage = (
      <div className="film-title">
        <p className="film-presents">{names} present</p>
        <h2>{stats.year}</h2>
        <p className="film-sub">
          A year in {plural(stats.moments.length, 'part')}
        </p>
      </div>
    )
  } else if (scene.type === 'chapter') {
    stage = (
      <div className="film-chapter">
        <p className="film-presents">Part {scene.no}</p>
        <h2>{scene.moment.title}</h2>
        <p className="film-sub">
          {scene.moment.place}
          {scene.moment.country ? `, ${scene.moment.country}` : ''}
        </p>
        <p className="film-sub">{fmtRange(scene.moment.start_date, scene.moment.end_date)}</p>
      </div>
    )
  } else if (scene.type === 'shot') {
    const m = scene.media
    stage = (
      <div className="film-shot">
        {m.kind === 'photo' ? (
          <>
            <img className="film-backdrop" src={m.thumb_url || m.url} alt="" aria-hidden="true" />
            <img className={`film-image kb-${index % 4}`} src={m.url} alt={m.caption} style={{ animationDuration: `${durations[index] + 400}ms` }} />
          </>
        ) : (
          <video ref={video} className="film-image" src={m.url} autoPlay muted={muted} playsInline onEnded={() => goTo(index + 1)} />
        )}
        <p className="film-where">{scene.moment.title}</p>
        {m.caption && <p className="film-caption">{m.caption}</p>}
      </div>
    )
  } else {
    stage = (
      <div className="film-credits">
        <div className="film-roll" style={{ animationDuration: `${durations[index]}ms` }}>
          <h2>{stats.year}</h2>
          <p className="credit-role">Starring</p>
          <p className="credit-name">{settings.name_a}</p>
          <p className="credit-name">{settings.name_b}</p>
          {stats.countries.length > 0 && (
            <>
              <p className="credit-role">Filmed on location in</p>
              {stats.countries.map((c) => (
                <p className="credit-name" key={c}>
                  {c}
                </p>
              ))}
            </>
          )}
          <p className="credit-role">In order of appearance</p>
          {stats.moments.map((m) => (
            <p className="credit-name" key={m.id}>
              {m.title}
            </p>
          ))}
          <p className="credit-role">Camera</p>
          <p className="credit-name">
            {[stats.photos ? plural(stats.photos, 'photo') : '', stats.videos ? plural(stats.videos, 'video') : ''].filter(Boolean).join(', ') || 'Nothing shot yet'}
          </p>
          <p className="credit-end">See you in {stats.year + 1}</p>
        </div>
      </div>
    )
  }

  return (
    <div className={`film ${paused ? 'is-paused' : ''}`} role="dialog" aria-modal="true" aria-label={`${stats.year}, the film`}>
      <div className="film-stage" key={index} onClick={() => setPaused((p) => !p)}>
        {stage}
      </div>

      {ended && (
        <div className="film-ended">
          <button
            type="button"
            className="btn btn-on-dark"
            onClick={() => {
              setEnded(false)
              goTo(0)
            }}
          >
            Watch again
          </button>
          <button type="button" className="btn btn-on-dark" onClick={onClose}>
            Close
          </button>
        </div>
      )}

      <div className="film-controls">
        <button
          type="button"
          className="film-scrub"
          aria-label="Seek"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            setEnded(false)
            goTo(Math.floor(((e.clientX - box.left) / box.width) * scenes.length))
          }}
        >
          <span style={{ width: `${total * 100}%` }} />
        </button>
        <div className="film-buttons">
          <button type="button" className="icon-btn" onClick={() => jumpChapter(-1)} aria-label="Previous part">
            <Icon name="left" />
          </button>
          <button type="button" className="icon-btn" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Play' : 'Pause'}>
            <Icon name={paused ? 'play' : 'pause'} />
          </button>
          <button type="button" className="icon-btn" onClick={() => jumpChapter(1)} aria-label="Next part">
            <Icon name="right" />
          </button>
          <span className="film-now">
            {scene.type === 'shot' || scene.type === 'chapter' ? scene.moment.title : scene.type === 'title' ? `${stats.year}` : 'Credits'}
          </span>
          {stats.videos > 0 && (
            <button type="button" className="icon-btn" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Turn video sound on' : 'Turn video sound off'}>
              <Icon name={muted ? 'mute' : 'sound'} />
            </button>
          )}
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
      </div>
    </div>
  )
}
