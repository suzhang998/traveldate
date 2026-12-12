import { calendarOffer } from './calendar'
import { useState, type FormEvent } from 'react'
import type { Kind, Moment } from '../lib/types'
import { countryAt, searchPlaces, type PlaceHit } from '../lib/geo'
import { useStore } from '../lib/store'
import { normalizeMoment } from '../lib/cities'
import { nowIso, toDateStr, uid, todayStr } from '../lib/util'
import { themeImage, themeOf, THEME_NAMES } from '../lib/themes'
import { Modal, Segmented } from './ui'

interface Props {
  moment?: Moment
  /** A spot picked on the map: [lng, lat]. */
  at?: [number, number] | null
  onClose: () => void
  onSaved?: (m: Moment) => void
}

export function MomentForm({ moment, at, onClose, onSaved }: Props) {
  const { saveMoment, say } = useStore()
  const [title, setTitle] = useState(moment?.title ?? '')
  const [kind, setKind] = useState<Kind>(moment?.kind ?? 'trip')
  const [place, setPlace] = useState(moment?.place ?? '')
  const [country, setCountry] = useState(moment?.country ?? (at ? countryAt(at[0], at[1]) : ''))
  const [coords, setCoords] = useState<[number, number] | null>(moment ? [moment.lng, moment.lat] : at ?? null)
  const [start, setStart] = useState(moment?.start_date ?? toDateStr(new Date()))
  const [end, setEnd] = useState(moment?.end_date ?? '')
  const [story, setStory] = useState(moment?.story ?? '')
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<PlaceHit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const search = async () => {
    if (!query.trim()) return
    setSearching(true)
    setError('')
    try {
      const found = await searchPlaces(query.trim())
      setHits(found)
    } catch {
      setHits(null)
      setError('Place search isn’t reachable right now. Close this, choose “Add a place” on the map and click the spot instead.')
    } finally {
      setSearching(false)
    }
  }

  const choose = (hit: PlaceHit) => {
    setPlace(hit.name)
    setCountry(countryAt(hit.lng, hit.lat) || hit.country)
    setCoords([hit.lng, hit.lat])
    setHits(null)
    setQuery('')
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return setError('Give this moment a title.')
    if (!coords) return setError('Pin it first: search for the place above and pick a result.')
    if (end && end < start) return setError('The end date is before the start date.')
    setSaving(true)
    setError('')
    const m: Moment = {
      id: moment?.id ?? uid(),
      title: title.trim(),
      kind,
      place: place.trim() || country || 'Somewhere',
      country: country.trim(),
      lng: coords[0],
      lat: coords[1],
      start_date: start,
      end_date: end && end !== start ? end : null,
      story: story.trim(),
      cover_id: moment?.cover_id ?? null,
      flights: moment?.flights ?? [],
      stays: moment?.stays ?? [],
      cities: moment?.cities ?? [],
      spots: moment?.spots ?? [],
      created_at: moment?.created_at ?? nowIso(),
    }
    try {
      await saveMoment(normalizeMoment(m))
      say(moment ? 'Moment saved' : 'Moment added', !moment && (m.end_date ?? m.start_date) >= todayStr() ? calendarOffer(m.id) : undefined)
      onSaved?.(m)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Try again.')
      setSaving(false)
    }
  }

  return (
    <Modal title={moment ? 'Edit moment' : 'Add a moment'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Lisbon in the rain" maxLength={80} />
        </label>

        <div className="field">
          <span>What was it?</span>
          <Segmented<Kind> label="Kind of moment" value={kind} onChange={setKind} options={[{ value: 'trip', label: 'A trip' }, { value: 'celebration', label: 'A celebration' }]} />
        </div>

        <div className="field">
          <span>Find the place</span>
          <div className="row">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  search()
                }
              }}
              placeholder="City, town or landmark"
            />
            <button type="button" className="btn btn-quiet" onClick={search} disabled={searching}>
              {searching ? 'Searching' : 'Search'}
            </button>
          </div>
          {hits && (
            <ul className="hits">
              {hits.length === 0 && <li className="muted">Nothing found. Try a nearby city.</li>}
              {hits.map((hit, i) => (
                <li key={i}>
                  <button type="button" onClick={() => choose(hit)}>
                    <strong>{hit.name}</strong>
                    <span>{[hit.region, hit.country].filter(Boolean).join(', ')}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className={`pinned ${coords ? 'is-set' : ''}`}>
            {coords ? `Pinned at ${Math.abs(coords[1]).toFixed(2)}°${coords[1] >= 0 ? 'N' : 'S'}, ${Math.abs(coords[0]).toFixed(2)}°${coords[0] >= 0 ? 'E' : 'W'}` : 'Not pinned on the map yet'}
          </p>
        </div>

        <div className="row">
          <label className="field">
            <span>Place name</span>
            <input value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Lisbon" maxLength={60} />
          </label>
          <label className="field">
            <span>Country</span>
            <input value={country} onChange={(e) => setCountry(e.target.value)} placeholder="Portugal" maxLength={60} />
          </label>
        </div>

        <div className="row">
          <label className="field">
            <span>Starts</span>
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
          </label>
          <label className="field">
            <span>Ends (optional)</span>
            <input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>

        <p className="field-help">A start date in the future makes it an upcoming trip with a countdown.</p>

        <label className="field">
          <span>The story</span>
          <textarea value={story} onChange={(e) => setStory(e.target.value)} rows={4} placeholder="What you want to remember about it, or what you are looking forward to" />
        </label>

        <div className="theme-preview" style={{ backgroundImage: `url("${themeImage(themeOf(title, story, kind), moment?.id ?? 'new')}")` }} role="img" aria-label={`Card background: ${THEME_NAMES[themeOf(title, story, kind)]}`}>
          <p>
            <strong>{title.trim() || 'Your title'}</strong>
            <span>Background: {THEME_NAMES[themeOf(title, story, kind)]}</span>
          </p>
        </div>
        <p className="field-help">The background follows the words in the title and story (Christmas, beach, anniversary, concert, road trip and so on). A cover photo replaces it once you add photos.</p>

        {error && <p className="form-error" role="alert">{error}</p>}

        <footer className="form-foot">
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={saving}>
            {saving ? 'Saving' : moment ? 'Save moment' : 'Add moment'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
