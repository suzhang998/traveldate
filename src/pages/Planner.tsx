import { useEffect, useMemo, useRef, useState } from 'react'
import type { Mode } from '../lib/types'
import { useStore } from '../lib/store'
import { go } from '../lib/router'
import { MODES } from '../lib/cities'
import { cityFinder, fold, searchCitiesOnline, suggestCities, type CityHit } from '../lib/places'
import type { AiPlan } from '../lib/ai'
import type { BookPlan } from '../lib/bookingLinks'
import { AiChat } from '../components/aichat'
import { BookingLinks } from '../components/booking'
import { planToMoment, readPlan, type DraftCity, type DraftPlan, type DraftRide, type DraftSpot } from '../lib/planParse'
import type { TicketFlight } from '../lib/ticket'
import { addDays, daysBetween, fmtRange, fmtShort, plural, todayStr, uid } from '../lib/util'
import { MiniMap, type MapContext } from '../components/MiniMap'
import { Icon } from '../components/ui'

interface Row {
  key: string
  city: CityHit | null
  nights: number
  mode: Mode
  rides: DraftRide[]
  spots: DraftSpot[]
  stay: string
  stayNote: string
  readArrive: string // the arrival day as written in a PDF, to move its places and journeys with the dates
}

const blank = (): Row => ({ key: uid(), city: null, nights: 2, mode: 'train', rides: [], spots: [], stay: '', stayNote: '', readArrive: '' })

/** A time read from a PDF keeps its clock time but follows the city's arrival day. */
const redate = (stamp: string, day: string) => (stamp.length >= 16 ? `${day}T${stamp.slice(11, 16)}` : '')

/** A text box that suggests cities as you type (from the built-in list) and can look further online. */
function CityPicker({ value, onPick, autoFocus }: { value: CityHit | null; onPick: (c: CityHit | null) => void; autoFocus?: boolean }) {
  const [text, setText] = useState(value ? value.name : '')
  const [hits, setHits] = useState<CityHit[]>([])
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => setText(value ? value.name : ''), [value])

  useEffect(() => {
    if (value && text === value.name) return
    let live = true
    suggestCities(text).then((list) => live && setHits(list))
    return () => {
      live = false
    }
  }, [text, value])

  useEffect(() => {
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    window.addEventListener('pointerdown', away)
    return () => window.removeEventListener('pointerdown', away)
  }, [])

  const choose = (c: CityHit) => {
    onPick(c)
    setText(c.name)
    setOpen(false)
    setNote('')
  }

  const online = async () => {
    setNote('Searching')
    try {
      const list = await searchCitiesOnline(text.trim())
      setHits(list)
      setNote(list.length ? '' : 'Nothing found. Try another spelling.')
    } catch {
      setNote('The online search can’t be reached right now.')
    }
  }

  return (
    <div className={`citypick ${value ? 'is-set' : ''}`} ref={box}>
      <input
        value={text}
        autoFocus={autoFocus}
        onChange={(e) => {
          setText(e.target.value)
          setOpen(true)
          if (value) onPick(null)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (hits[0] && open) choose(hits[0])
          }
          if (e.key === 'Escape') setOpen(false)
        }}
        placeholder="City"
        aria-label="City"
        role="combobox"
        aria-expanded={open && text.trim().length >= 2}
        autoComplete="off"
      />
      {value && <span className="citypick-country">{value.country}</span>}
      {open && !value && text.trim().length >= 2 && (
        <ul className="hits citypick-list">
          {hits.map((c, i) => (
            <li key={`${c.name}-${c.country}-${i}`}>
              <button type="button" onClick={() => choose(c)}>
                <strong>{c.name}</strong>
                <span>{c.country}</span>
              </button>
            </li>
          ))}
          <li>
            <button type="button" className="citypick-more" onClick={online}>
              <Icon name="globe" size={15} /> {note || `Look for “${text.trim()}” online (smaller towns)`}
            </button>
          </li>
        </ul>
      )}
    </div>
  )
}

export function PlannerPage() {
  const { settings, saveMoment, say } = useStore()
  const [title, setTitle] = useState('')
  const [start, setStart] = useState(addDays(todayStr(), 30))
  const [rows, setRows] = useState<Row[]>([blank()])
  const [flights, setFlights] = useState<TicketFlight[]>([])
  const [readStart, setReadStart] = useState('') // the first day as written in the PDF, to move its flights if the date is changed
  const [reading, setReading] = useState(false)
  const [report, setReport] = useState<{ file: string; lines: string[] } | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const [ai, setAi] = useState(() => {
    try {
      return window.localStorage.getItem('planner:ai') === '1'
    } catch {
      return false
    }
  })
  const toggleAi = () => {
    setAi((on) => {
      try {
        window.localStorage.setItem('planner:ai', on ? '0' : '1')
      } catch {
        /* storage off */
      }
      return !on
    })
  }

  // Each city's dates follow from the start date and the nights before it.
  const stops = useMemo(() => {
    let day = start
    return rows.map((r) => {
      const arrive = day
      day = addDays(day, Math.max(0, r.nights))
      return { row: r, arrive, leave: day }
    })
  }, [rows, start])
  const placed = stops.filter((s) => s.row.city)
  const end = stops.length ? stops[stops.length - 1].leave : start
  const points = useMemo(() => placed.map((s): [number, number] => [s.row.city!.lng, s.row.city!.lat]), [placed])
  const oneCountry = placed.length > 0 && placed.every((s) => s.row.city!.country === placed[0].row.city!.country)

  // What the assistant is told about the plan as it stands, and what the booking links are built from.
  const asAiPlan = useMemo<AiPlan | null>(
    () =>
      placed.length
        ? {
            title,
            start_date: start,
            cities: placed.map((s) => ({
              name: s.row.city!.name,
              country: s.row.city!.country,
              nights: s.row.nights,
              arrive_by: s.row.mode,
              stay: s.row.stay,
              places: s.row.spots.map((p) => ({ name: p.name, kind: p.kind, note: p.note, day: p.day && s.row.readArrive ? Math.max(1, daysBetween(s.row.readArrive, p.day) + 1) : 0 })),
            })),
          }
        : null,
    [placed, title, start],
  )
  const bookPlan = useMemo<BookPlan>(
    () => ({ start_date: start, end_date: end > start ? end : null, flights: [], cities: placed.map((s, i) => ({ name: s.row.city!.name, country: s.row.city!.country, arrive: s.arrive, leave: s.leave, transports: i > 0 ? [{ mode: s.row.mode }] : [] })) }),
    [placed, start, end],
  )
  const facts = `Today is ${todayStr()}. The travellers are ${settings.name_a} and ${settings.name_b}.${settings.home_place ? ` They live in ${settings.home_place}.` : ''}`

  /** Puts a plan from the assistant into the form. Returns the cities it could not find on the map. */
  const applyAi = async (plan: AiPlan): Promise<string[]> => {
    const { byName, toHit } = await cityFinder()
    const missing: string[] = []
    const next: Row[] = []
    let day = plan.start_date || start
    for (const c of plan.cities) {
      const rows = byName.get(fold(c.name.replace(/[.’']/g, ''))) ?? []
      const want = fold(c.country)
      let hit: CityHit | null = rows.map(toHit).find((h) => want && (fold(h.country).includes(want) || want.includes(fold(h.country)))) ?? (rows[0] && !want ? toHit(rows[0]) : null)
      if (!hit) {
        try {
          hit = (await searchCitiesOnline(`${c.name}, ${c.country}`))[0] ?? (await searchCitiesOnline(c.name))[0] ?? null
        } catch {
          hit = rows[0] ? toHit(rows[0]) : null
        }
      }
      if (!hit) {
        missing.push(c.name)
        continue
      }
      const arrive = day
      const leave = addDays(arrive, c.nights)
      next.push({
        key: uid(),
        city: hit,
        nights: c.nights,
        mode: c.arrive_by,
        rides: [],
        spots: c.places.map((p) => ({ name: p.name, kind: p.kind, note: p.note, day: p.day > 0 ? [addDays(arrive, p.day - 1), leave].sort()[0] : '' })),
        stay: c.stay,
        stayNote: '',
        readArrive: arrive,
      })
      day = leave
    }
    if (next.length) {
      setRows(next)
      setFlights([])
      setReadStart('')
      setReport(null)
      if (plan.title) setTitle(plan.title)
      if (plan.start_date) setStart(plan.start_date)
    }
    return missing
  }

  const patch = (key: string, change: Partial<Row>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...change } : r)))

  const fromPdf = async (file: File | undefined) => {
    if (!file) return
    setReading(true)
    setError('')
    setReport(null)
    try {
      const plan = await readPlan(file, { a: settings.name_a, b: settings.name_b })
      setTitle(plan.title)
      setStart(plan.start)
      setReadStart(plan.start)
      setFlights(plan.flights)
      setRows(
        plan.cities.map((c, i) => {
          const next = plan.cities[i + 1]
          const nights = Math.max(0, daysBetween(c.arrive, next ? next.arrive : plan.end))
          return { key: uid(), city: { name: c.name, country: c.country, lat: c.lat, lng: c.lng }, nights, mode: c.rides[0]?.mode ?? 'train', rides: c.rides, spots: c.spots, stay: c.stay, stayNote: c.stayNote, readArrive: c.arrive }
        }),
      )
      const count = (n: number, one: string, many?: string) => (n ? plural(n, one, many) : '')
      const found = [
        count(plan.cities.length, 'city', 'cities'),
        count(plan.cities.reduce((n, c) => n + c.spots.length, 0), 'place'),
        count(plan.cities.filter((c) => c.stay).length, 'stay'),
        count(plan.cities.reduce((n, c) => n + c.rides.length, 0), 'journey'),
        count(plan.flights.length, 'flight'),
      ].filter(Boolean)
      const lines = [`Found ${found.join(', ')}. Check the cities and nights, then create the plan.`]
      if (plan.guessedAirports.length) lines.push(`Airports picked from the city names: ${plan.guessedAirports.join(', ')}.`)
      if (plan.skipped.length) lines.push(`Left out, because it comes before the first dated day: ${plan.skipped.join(', ')}.`)
      if (plan.unplaced.length) lines.push(`Could not place on the map: ${plan.unplaced.join(', ')}. Add ${plan.unplaced.length === 1 ? 'it' : 'them'} as a city by hand.`)
      setReport({ file: file.name, lines })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That PDF could not be read.')
    } finally {
      setReading(false)
      if (picker.current) picker.current.value = ''
    }
  }

  const create = async () => {
    if (!placed.length) return setError('Add at least one city. Start typing and pick it from the list.')
    if (rows.some((r) => !r.city)) return setError('One of the cities is not picked from the list yet. Pick it, or remove the row.')
    setSaving(true)
    setError('')
    try {
      const cities: DraftCity[] = placed.map((s, i) => {
        // Anything read from a PDF moves with the city if its dates were changed here.
        const moved = s.row.readArrive ? daysBetween(s.row.readArrive, s.arrive) : 0
        const rides = s.row.rides.length ? s.row.rides.map((r) => ({ ...r, depart: redate(r.depart, s.arrive), arrive: redate(r.arrive, s.arrive) })) : i > 0 ? [{ mode: s.row.mode, depart: '', arrive: '', note: 'Not booked yet.' }] : []
        return { ...s.row.city!, arrive: s.arrive, leave: s.leave, rides, spots: s.row.spots.map((p) => ({ ...p, day: p.day ? addDays(p.day, moved) : '' })), stay: s.row.stay, stayNote: s.row.stayNote }
      })
      const shift = readStart ? daysBetween(readStart, start) : 0
      const stamp = (t: string) => (t ? `${addDays(t.slice(0, 10), shift)}${t.slice(10)}` : '')
      const plan: DraftPlan = {
        title: title.trim() || `Trip to ${[...new Set(cities.map((c) => c.country))].join(' and ')}`,
        start,
        end,
        cities,
        flights: flights.map((f) => ({ ...f, depart: stamp(f.depart), arrive: stamp(f.arrive) })),
        undated: false,
        unplaced: [],
        skipped: [],
        guessedAirports: [],
      }
      const moment = await planToMoment(plan)
      await saveMoment(moment)
      say('Plan created')
      go(`moments/${moment.id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the plan. Try again.')
      setSaving(false)
    }
  }

  return (
    <div className="page planpage">
      <header className="page-head">
        <div>
          <h1>Planner</h1>
          <p className="lede">Sketch a trip in a minute: pick the cities, set the nights, and fill in tickets and places later.</p>
        </div>
        <div className="page-head-actions">
          <input ref={picker} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => fromPdf(e.target.files?.[0])} />
          <button type="button" className={`btn ${ai ? '' : 'btn-quiet'}`} onClick={toggleAi} aria-pressed={ai}>
            <Icon name="star" size={16} /> {ai ? 'Planning with AI' : 'Use AI to plan'}
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => picker.current?.click()} disabled={reading}>
            <Icon name="ticket" size={16} /> {reading ? 'Reading the plan' : 'Start from a plan in PDF'}
          </button>
        </div>
      </header>

      {report && (
        <div className="plan-report" role="status">
          <p className="plan-report-file">Read from {report.file}</p>
          {report.lines.map((l, i) => (
            <p key={i}>{l}</p>
          ))}
        </div>
      )}

      {ai && <AiChat facts={facts} current={asAiPlan} onApply={applyAi} />}

      <div className="planpage-grid">
        <section className="planform">
          <div className="row">
            <label className="field">
              <span>Trip name (optional)</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Japan in winter" maxLength={90} />
            </label>
            <label className="field field-narrow field-date">
              <span>First day</span>
              <input type="date" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} />
            </label>
          </div>

          <h2 className="planform-title">Cities, in order</h2>
          <ol className="planrows">
            {stops.map(({ row, arrive, leave }, i) => (
              <li key={row.key} className="planrow">
                <span className="city-no">{i + 1}</span>
                <div className="planrow-main">
                  <div className="planrow-top">
                    <CityPicker value={row.city} onPick={(c) => patch(row.key, { city: c })} autoFocus={i > 0 && !row.city} />
                    <div className="nights" role="group" aria-label={`Nights in ${row.city?.name ?? 'this city'}`}>
                      <button type="button" className="icon-btn" onClick={() => patch(row.key, { nights: Math.max(0, row.nights - 1) })} aria-label="One night fewer" disabled={row.nights === 0}>
                        <Icon name="minus" size={16} />
                      </button>
                      <span>
                        <strong>{row.nights}</strong> {row.nights === 1 ? 'night' : 'nights'}
                      </span>
                      <button type="button" className="icon-btn" onClick={() => patch(row.key, { nights: Math.min(60, row.nights + 1) })} aria-label="One night more">
                        <Icon name="plus" size={16} />
                      </button>
                    </div>
                    <button type="button" className="icon-btn" onClick={() => setRows((list) => (list.length > 1 ? list.filter((r) => r.key !== row.key) : [blank()]))} aria-label={`Remove ${row.city?.name ?? 'this city'}`}>
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                  <p className="planrow-meta">
                    <span className="date-chip">
                      <Icon name="calendar" size={14} /> {fmtRange(arrive, leave === arrive ? null : leave)}
                    </span>
                    {i > 0 && (
                      <label className="planrow-by">
                        <span>arriving by</span>
                        <select value={row.mode} onChange={(e) => patch(row.key, { mode: e.target.value as Mode, rides: row.rides.map((r, k) => (k === 0 ? { ...r, mode: e.target.value as Mode } : r)) })}>
                          {MODES.map((m) => (
                            <option key={m.value} value={m.value}>
                              {m.label.toLowerCase()}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </p>
                  {(row.spots.length > 0 || row.stay || row.rides.length > 0) && (
                    <p className="planrow-found">
                      {[row.stay && `Staying at ${row.stay}`, row.rides[0]?.note, row.spots.length ? `${plural(row.spots.length, 'place')}: ${row.spots.slice(0, 4).map((s) => s.name).join(', ')}${row.spots.length > 4 ? '…' : ''}` : ''].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <button type="button" className="btn btn-quiet" onClick={() => setRows((list) => [...list, blank()])}>
            <Icon name="plus" size={16} /> Add a city
          </button>

          {flights.length > 0 && (
            <p className="planrow-found planform-flights">
              <Icon name="plane" size={15} /> {plural(flights.length, 'flight')} from the PDF will be added: {flights.map((f) => `${f.number || 'flight'} ${f.from} to ${f.to}`).join(', ')}.
            </p>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="planform-foot">
            <button type="button" className="btn" onClick={create} disabled={saving}>
              {saving ? 'Creating' : 'Create the plan'}
            </button>
            <span className="muted">It opens as a trip you can keep filling in. The booking links for this plan are below.</span>
          </div>
        </section>

        <aside className="planpreview">
          <div className="planpreview-map">
            {placed.length ? (
              <MiniMap country={placed[0].row.city!.country} fit={oneCountry ? 'country' : 'points'} points={points} minSpanKm={250} margin={0.2} label="The route of this plan">
                {({ project }: MapContext) => {
                  const xy = placed.map((s) => project([s.row.city!.lng, s.row.city!.lat]))
                  return (
                    <>
                      {xy.length > 1 && <polyline className="mm-route" points={xy.filter(Boolean).map((p) => p!.join(',')).join(' ')} />}
                      {placed.map((s, i) =>
                        xy[i] ? (
                          <g key={s.row.key} transform={`translate(${xy[i]![0]},${xy[i]![1]})`}>
                            <circle className="mm-stop" r={11} />
                            <text className="mm-stop-no" y={4} textAnchor="middle">
                              {i + 1}
                            </text>
                            <text className="mm-label mm-label-small" y={-15} textAnchor="middle">
                              {s.row.city!.name}
                            </text>
                          </g>
                        ) : null,
                      )}
                    </>
                  )
                }}
              </MiniMap>
            ) : (
              <p className="mapcard-empty">Pick the first city and the route starts drawing itself here.</p>
            )}
          </div>
          <div className="planpreview-text">
            <p className="planpreview-total">{placed.length ? `${plural(daysBetween(start, end) + 1, 'day')}, ${plural(placed.length, 'city', 'cities')}` : 'Nothing planned yet'}</p>
            <p className="muted">{placed.length ? `${fmtShort(start)} to ${fmtShort(end)} ${end.slice(0, 4)}` : 'Your plan’s dates show up here.'}</p>
          </div>
        </aside>
      </div>

      {placed.length > 0 && <BookingLinks plan={bookPlan} open />}
    </div>
  )
}
