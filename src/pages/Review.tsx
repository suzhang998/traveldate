import { useMemo, useState } from 'react'
import { coverOf, useStore } from '../lib/store'
import { yearStats, yearsWithMoments } from '../lib/stats'
import { fmtRange, monthName, plural } from '../lib/util'
import { FilmPlayer, StoryPlayer } from '../components/players'
import { Icon, Link, Photo } from '../components/ui'

export function Review() {
  const { moments, media, settings } = useStore()
  const years = useMemo(() => yearsWithMoments(moments), [moments])
  const [year, setYear] = useState<number | null>(null)
  const active = year ?? years[0] ?? null
  const [playing, setPlaying] = useState<null | 'story' | 'film'>(null)
  const [chapter, setChapter] = useState(-1)

  const stats = useMemo(() => (active ? yearStats(active, moments, media, settings) : null), [active, moments, media, settings])

  if (!stats) {
    return (
      <div className="page">
        <header className="page-head">
          <h1>Year in review</h1>
        </header>
        <div className="empty">
          <p>Your review builds itself from the trips you have taken. Once one has happened, its year appears here.</p>
          <Link to="moments" className="btn btn-quiet">
            Go to trips
          </Link>
        </div>
      </div>
    )
  }

  const covers = stats.moments.map((m) => coverOf(m, media)).filter(Boolean).slice(-3)

  const facts: [string, string][] = [
    ['Countries', stats.countries.length ? stats.countries.join(', ') : 'None pinned'],
    [stats.flownKm ? 'Distance flown' : 'Distance', stats.distanceKm ? `${stats.distanceKm.toLocaleString()} km` : 'Add flights to measure it'],
    ['Flights', stats.flights ? plural(stats.flights, 'flight') : 'None logged'],
    ['Days away', stats.daysAway ? plural(stats.daysAway, 'day') : 'None'],
    ['Hotel nights', stats.nights ? plural(stats.nights, 'night') : 'None logged'],
    ['Places visited', stats.spots ? plural(stats.spots, 'place') : 'None logged'],
    ['Busiest month', stats.busiestMonth ? monthName(stats.busiestMonth.month) : 'None'],
    ['On camera', [stats.photos ? plural(stats.photos, 'photo') : '', stats.videos ? plural(stats.videos, 'video') : ''].filter(Boolean).join(' and ') || 'Nothing yet'],
  ]

  return (
    <div className="page review">
      <header className="page-head">
        <h1>Year in review</h1>
        {years.length > 1 && (
          <div className="segmented" role="group" aria-label="Year">
            {years.map((y) => (
              <button key={y} type="button" aria-pressed={y === active} onClick={() => setYear(y)}>
                {y}
              </button>
            ))}
          </div>
        )}
      </header>

      <section className="poster">
        <div className="poster-words">
          <p className="poster-year">{stats.year}</p>
          <p className="poster-line">
            {plural(stats.moments.length, 'moment')}
            {stats.countries.length ? ` in ${plural(stats.countries.length, 'country', 'countries')}` : ''}, told two ways.
          </p>
          <div className="poster-actions">
            <button
              type="button"
              className="btn"
              onClick={() => {
                setChapter(-1)
                setPlaying('film')
              }}
            >
              <Icon name="play" size={16} /> Watch the film
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => setPlaying('story')}>
              Play the story cards
            </button>
          </div>
        </div>
        <div className={`poster-stack poster-stack-${covers.length}`} aria-hidden="true">
          {covers.map((c, i) => (
            <Photo key={c!.id} media={c!} print className={`poster-print poster-print-${i}`} />
          ))}
        </div>
      </section>

      <section className="facts">
        <h2>The year in numbers</h2>
        <dl>
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="parts">
        <h2>The film, part by part</h2>
        <ol className="parts-row">
          {stats.moments.map((m, i) => {
            const cover = coverOf(m, media)
            return (
              <li key={m.id}>
                <button
                  type="button"
                  className="part"
                  onClick={() => {
                    setChapter(i)
                    setPlaying('film')
                  }}
                  aria-label={`Play part ${i + 1}: ${m.title}`}
                >
                  <span className="part-frame">
                    {cover ? <Photo media={cover} stamp={false} /> : <span className="part-blank" />}
                    <span className="part-play">
                      <Icon name="play" size={18} />
                    </span>
                  </span>
                  <span className="part-no">Part {i + 1}</span>
                  <span className="part-title">{m.title}</span>
                  <span className="part-meta">{fmtRange(m.start_date, m.end_date)}</span>
                </button>
              </li>
            )
          })}
        </ol>
      </section>

      {playing === 'story' && <StoryPlayer stats={stats} settings={settings} media={media} onClose={() => setPlaying(null)} onFilm={() => { setChapter(-1); setPlaying('film') }} />}
      {playing === 'film' && <FilmPlayer stats={stats} settings={settings} onClose={() => setPlaying(null)} startChapter={chapter} />}
    </div>
  )
}
