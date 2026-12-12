import { calendarOffer, openCalendar } from './calendar'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AiError, PREF_QUESTIONS, askPlanner, buildAdditions, buildPlan, decideFinal, type AiAddition, type AiContext, type AiPlan, type AiTurn } from '../lib/ai'
import { locatePlan, mergePlaces, planStops, toDraft, unmergePlaces, type Located, type MergedPlace } from '../lib/aiPlan'
import { fold } from '../lib/places'
import type { BookPlan } from '../lib/bookingLinks'
import type { Moment } from '../lib/types'
import { SPOT_KINDS } from '../lib/colors'
import { MODES } from '../lib/cities'
import { planToMoment } from '../lib/planParse'
import { go } from '../lib/router'
import { useStore } from '../lib/store'
import { addDays, daysBetween, fmtRange, fmtShort, plural, todayStr } from '../lib/util'
import { BookingLinks } from './booking'
import { MiniMap, type MapContext } from './MiniMap'
import { Icon, Link } from './ui'

interface Msg extends AiTurn {
  suggestions?: string[]
  confirm?: boolean // this message proposed the trip and asked whether to add it
  mergeInto?: string // ...and the proposal is to add places to this existing trip (its id)
}

/** Places the chat added to a trip you already had. */
interface Merged {
  tripId: string
  title: string
  added: MergedPlace[]
  skipped: string[]
  undone?: boolean
}

/** The trip being made from the chat, from the moment you say yes. */
interface Built {
  plan: AiPlan
  located?: Located[] // undefined while the cities are still being found on the map
  savedId?: string // set once it is in your trips
  held?: string[] // why it was not added by itself: a clash, no date, a city not found
}

const YES = 'Yes, add it'

/** The conversation survives a look at another page (the new trip, say) and coming back. A reload starts fresh. */
let kept: { msgs: Msg[]; built: Built | null; merged: Merged | null; start: string } | null = null

const OPENERS = ['Somewhere warm in February', 'A long weekend by train', 'Surprise us']

/** The three travel preferences, typed once above the chat and sent along with every message. */
function TravelPrefs({ prefs, onChange, shared }: { prefs: string[]; onChange: (p: string[]) => void; shared: boolean }) {
  return (
    <section className="aiprefs" aria-labelledby="aiprefs-title">
      <div className="aiprefs-head">
        <h2 id="aiprefs-title">What do you prefer when travelling?</h2>
        <p>Three things the assistant plans around in every chat. {shared ? 'They are shared between the two of you.' : 'Change them any time.'}</p>
      </div>
      <div className="aiprefs-grid">
        {PREF_QUESTIONS.map((q, i) => (
          <label key={q.label} className={`aipref c-${['pink', 'jade', 'azure'][i]}`}>
            <span>{q.label}</span>
            <input value={prefs[i]} onChange={(e) => onChange(prefs.map((p, k) => (k === i ? e.target.value : p)))} placeholder={q.hint} maxLength={140} />
          </label>
        ))}
      </div>
    </section>
  )
}

/** The route of a proposed plan on the sketch map. */
function RouteMap({ stops }: { stops: Located[] }) {
  const found = stops.filter((s) => s.hit)
  if (!found.length) return null
  const oneCountry = found.every((s) => s.hit!.country === found[0].hit!.country)
  return (
    <MiniMap country={found[0].hit!.country} fit={oneCountry ? 'country' : 'points'} points={found.map((s): [number, number] => [s.hit!.lng, s.hit!.lat])} minSpanKm={250} margin={0.2} label="The route of this plan">
      {({ project }: MapContext) => {
        const xy = found.map((s) => project([s.hit!.lng, s.hit!.lat]))
        return (
          <>
            {xy.length > 1 && <polyline className="mm-route" points={xy.filter(Boolean).map((p) => p!.join(',')).join(' ')} />}
            {found.map((s, i) =>
              xy[i] ? (
                <g key={`${s.city.name}-${i}`} transform={`translate(${xy[i]![0]},${xy[i]![1]})`}>
                  <circle className="mm-stop" r={11} />
                  <text className="mm-stop-no" y={4} textAnchor="middle">
                    {i + 1}
                  </text>
                  <text className="mm-label mm-label-small" y={-15} textAnchor="middle">
                    {s.city.name}
                  </text>
                </g>
              ) : null,
            )}
          </>
        )
      }}
    </MiniMap>
  )
}

/** Trips on the calendar from today on, told to the assistant so it can plan around them. */
const upcoming = (moments: Moment[]) => moments.filter((m) => m.kind === 'trip' && (m.end_date ?? m.start_date) >= todayStr()).slice(0, 12)
const tripLine = (m: Moment, code: string) => `- [${code}] "${m.title}", ${m.start_date} to ${m.end_date ?? m.start_date}${m.cities.length ? `: ${m.cities.map((c) => `${c.name} (${c.arrive} to ${c.leave})`).join(', ')}` : m.place ? `: ${m.place}` : ''}`
/** Trips whose dates overlap a span. Ending the day another begins is not a clash. */
const clashes = (moments: Moment[], start: string, end: string, except?: string) => moments.filter((m) => m.kind === 'trip' && m.id !== except && start < (m.end_date ?? m.start_date) && end > m.start_date)

/** The trip made from the chat: route map, dates, and each city's places under their days. */
function PlanCard({ built, start, onStart, onAdd, onUndo, onEdit, onMerge, saving, error }: { built: Built; start: string; onStart: (d: string) => void; onAdd: () => void; onUndo: () => void; onEdit: () => void; onMerge?: { title: string; run: () => void }; saving: boolean; error: string }) {
  const { plan, located, savedId, held } = built
  // Until the cities are found on the map every one is listed; after that, only the ones that can go on the trip.
  const stops = useMemo(() => planStops(located ? located.filter((l) => l.hit) : plan.cities.map((city) => ({ city, hit: null })), start), [located, plan, start])
  const end = stops.length ? stops[stops.length - 1].leave : start
  const places = stops.reduce((n, c) => n + c.city.places.length, 0)
  return (
    <article className={`plancard ${savedId ? 'is-saved' : ''}`} aria-label="The trip from your chat">
      <header className="plancard-head">
        <div className="plancard-title">
          <p className="plancard-kicker">{savedId ? 'Added to your trips' : 'Ready to add'}</p>
          <h3>{plan.title || 'Your trip'}</h3>
          <p className="plancard-sum">
            {plural(daysBetween(start, end) + 1, 'day')}, {plural(stops.length, 'city', 'cities')}, {plural(places, 'place')}
          </p>
          {savedId ? (
            <p className="plancard-range">{fmtRange(start, end)}</p>
          ) : (
            <>
              <label className="plancard-date">
                <span>First day</span>
                <input type="date" value={start} onChange={(e) => e.target.value && onStart(e.target.value)} />
              </label>
              <p className="plancard-range">{fmtRange(start, end)}</p>
            </>
          )}
        </div>
        <div className="plancard-map">{located ? <RouteMap stops={located} /> : <p className="mapcard-empty">Finding the cities on the map</p>}</div>
      </header>

      <ol className="plancard-cities">
        {stops.map((s, i) => (
          <li key={`${s.city.name}-${i}`} className="plancity">
            <div className="plancity-head">
              <span className="city-no">{i + 1}</span>
              <div>
                <h4>
                  {s.city.name}
                  <span>{s.city.country}</span>
                </h4>
                <p>
                  {fmtRange(s.arrive, s.leave === s.arrive ? null : s.leave)}, {plural(s.city.nights, 'night')}
                  {i > 0 && `, arriving by ${(MODES.find((m) => m.value === s.city.arrive_by)?.label ?? s.city.arrive_by).toLowerCase()}`}
                  {s.city.stay && `, staying at ${s.city.stay}`}
                </p>
              </div>
            </div>
            <div className="plandays">
              {[...s.days.map((d) => ({ key: `d${d.n}`, label: fmtShort(d.date), tag: `Day ${d.n}`, places: d.places })), ...(s.anyDay.length ? [{ key: 'any', label: 'Any day', tag: '', places: s.anyDay }] : [])].map((d) => (
                <section key={d.key} className="planday">
                  <h5>
                    {d.label}
                    {d.tag && <span>{d.tag}</span>}
                  </h5>
                  <ul>
                    {d.places.map((p, k) => (
                      <li key={k}>
                        <span className={`plandot bg-${SPOT_KINDS.find((x) => x.value === p.kind)?.color ?? 'violet'}`} aria-hidden="true" />
                        <span>
                          <strong>{p.name}</strong>
                          {p.note && <em>{p.note}</em>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </li>
        ))}
      </ol>

      {!savedId && held && held.length > 0 && (
        <ul className="plancard-held" role="status">
          {held.map((h) => (
            <li key={h}>{h}</li>
          ))}
        </ul>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="plancard-foot">
        {savedId ? (
          <>
            <button type="button" className="btn" onClick={() => go(`moments/${savedId}`)}>
              Open the trip
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => openCalendar(savedId)}>
              <Icon name="calendar" size={16} /> Add to calendar
            </button>
            <button type="button" className="btn btn-quiet" onClick={onUndo} disabled={saving}>
              {saving ? 'Removing' : 'Undo, remove it'}
            </button>
            <span className="muted">Want changes? Keep chatting, confirm again, and this trip is updated.</span>
          </>
        ) : (
          <>
            <button type="button" className="btn" onClick={onAdd} disabled={saving || !located || located.every((l) => !l.hit)}>
              {saving ? 'Adding' : onMerge ? 'Add as a separate trip' : 'Add to our trips'}
            </button>
            {onMerge && (
              <button type="button" className="btn btn-quiet" onClick={onMerge.run} disabled={saving}>
                Add these places to “{onMerge.title}” instead
              </button>
            )}
            <button type="button" className="btn btn-quiet" onClick={onEdit} disabled={saving}>
              Edit by hand first
            </button>
          </>
        )}
      </footer>
    </article>
  )
}

/** What the chat added to a trip you already had, grouped by day, with a way to take it back out. */
function MergeCard({ merged, onUndo, saving, error }: { merged: Merged; onUndo: () => void; saving: boolean; error: string }) {
  const days = [...new Set(merged.added.map((p) => `${p.date}|${p.city}`))].sort()
  return (
    <article className={`plancard mergecard ${merged.undone ? '' : 'is-saved'}`} aria-label="Places added to your trip">
      <header className="plancard-title">
        <p className="plancard-kicker">{merged.undone ? 'Taken back out' : `Added to “${merged.title}”`}</p>
        <h3>{plural(merged.added.length, 'place')} {merged.undone ? 'removed again' : 'added'}</h3>
        <p className="plancard-sum">Nothing else on the trip was changed.</p>
      </header>
      <div className="plandays">
        {days.map((key) => {
          const [date, city] = key.split('|')
          return (
            <section key={key} className="planday">
              <h5>
                {date ? fmtShort(date) : 'Any day'}
                <span>{city}</span>
              </h5>
              <ul>
                {merged.added.filter((p) => p.date === date && p.city === city).map((p) => (
                  <li key={p.spotId}>
                    <span className={`plandot bg-${SPOT_KINDS.find((x) => x.value === p.kind)?.color ?? 'violet'}`} aria-hidden="true" />
                    <span>
                      <strong>{p.name}</strong>
                      {p.note && <em>{p.note}</em>}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
      {merged.skipped.length > 0 && <p className="plancard-held">Left out: {merged.skipped.join(', ')}.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="plancard-foot">
        <button type="button" className="btn" onClick={() => go(`moments/${merged.tripId}`)}>
          Open the trip
        </button>
        {!merged.undone && (
          <button type="button" className="btn btn-quiet" onClick={onUndo} disabled={saving}>
            {saving ? 'Removing' : 'Undo, take them out'}
          </button>
        )}
      </footer>
    </article>
  )
}

/**
 * Planning by chat. The assistant asks, proposes the trip in words and asks for a yes. Nothing
 * is created before that. After the yes, the plan is written out, checked against the trips
 * you already have, and added to your trips.
 */
export function AiChat({ onEdit }: { onEdit: (plan: AiPlan) => void }) {
  const { settings, moments, saveMoment, deleteMoment, say, ai, saveAiPrefs } = useStore()
  const hasKey = !!ai.key
  const [prefs, setPrefs] = useState(ai.prefs)
  const unsaved = useRef<string[] | null>(null) // preferences typed here and not yet saved
  const [msgs, setMsgs] = useState<Msg[]>(() => kept?.msgs ?? [])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<'' | 'chat' | 'build' | 'merge'>('')
  const [error, setError] = useState('')
  const [built, setBuilt] = useState<Built | null>(() => kept?.built ?? null)
  const [merged, setMerged] = useState<Merged | null>(() => kept?.merged ?? null)
  const [start, setStart] = useState(() => kept?.start ?? addDays(todayStr(), 30))
  useEffect(() => {
    kept = { msgs, built, merged, start }
  }, [msgs, built, merged, start])
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const log = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)

  // Typing a preference saves it a moment after the last keystroke, and on leaving the page.
  const editPrefs = (next: string[]) => {
    setPrefs(next)
    unsaved.current = next
  }
  useEffect(() => {
    if (!unsaved.current) return
    const timer = window.setTimeout(() => {
      const mine = unsaved.current
      unsaved.current = null
      if (mine) saveAiPrefs(mine).catch(() => {})
    }, 800)
    return () => window.clearTimeout(timer)
  }, [prefs, saveAiPrefs])
  const flush = useRef(saveAiPrefs)
  flush.current = saveAiPrefs
  useEffect(
    () => () => {
      if (unsaved.current) flush.current(unsaved.current).catch(() => {})
    },
    [],
  )
  // Preferences the other person changed arrive through the store; take them unless you are mid-edit.
  useEffect(() => {
    if (!unsaved.current) setPrefs(ai.prefs)
  }, [ai.prefs])

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: 'smooth' })
  }, [msgs, busy])

  const ahead = useMemo(() => upcoming(moments).filter((m) => m.id !== built?.savedId), [moments, built?.savedId])
  const ctx: AiContext = {
    facts: `Today is ${todayStr()}. The travellers are ${settings.name_a} and ${settings.name_b}.${settings.home_place ? ` They live in ${settings.home_place}.` : ''}`,
    prefs,
    trips: ahead.map((m, i) => tripLine(m, `T${i + 1}`)).join('\n'),
  }
  const byCode = (code: string) => ahead[Number(code.replace(/^T/, '')) - 1]?.id
  const filled = prefs.filter((p) => p.trim())
  const hello = [
    `Hi ${settings.name_a} and ${settings.name_b}!`,
    filled.length ? `I’ll plan around what you told me: ${filled.join('; ')}.` : 'Filling in your three preferences above helps me get it right.',
    ahead.length ? `I can see ${ahead.length === 1 ? `“${ahead[0].title}” (${fmtRange(ahead[0].start_date, ahead[0].end_date)})` : `your ${ahead.length} upcoming trips, the next being “${ahead[0].title}” (${fmtRange(ahead[0].start_date, ahead[0].end_date)})`}, so I’ll keep new plans clear of ${ahead.length === 1 ? 'it' : 'them'}.` : '',
    'Where are you thinking of going?',
  ].filter(Boolean).join(' ')

  /** Puts the built plan in your trips (or updates the one this chat already added). */
  const add = async (b: Built, first: string): Promise<string | null> => {
    if (!b.located) return null
    setSaving(true)
    setSaveError('')
    try {
      const moment = await planToMoment(toDraft(b.plan, b.located, first))
      const saved = b.savedId ? { ...moment, id: b.savedId } : moment
      await saveMoment(saved)
      say(b.savedId ? 'Trip updated from your chat' : 'Trip added from your chat', calendarOffer(saved.id))
      return saved.id
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Could not save the trip. Try again.')
      return null
    } finally {
      setSaving(false)
    }
  }

  /** After a yes: have the plan written, find its cities, check it against your trips, and add it. */
  const build = async (history: Msg[]) => {
    setBusy('build')
    setError('')
    try {
      const { plan } = await buildPlan(history.map(({ role, text: t }) => ({ role, text: t })), ctx)
      const first = plan.start_date || start
      if (plan.start_date) setStart(plan.start_date)
      const savedId = built?.savedId
      let next: Built = { plan, savedId }
      setBuilt(next)
      const located = await locatePlan(plan).catch(() => plan.cities.map((city) => ({ city, hit: null })))
      const stops = planStops(located.filter((l) => l.hit), first)
      const end = stops.length ? stops[stops.length - 1].leave : first
      const missing = located.filter((l) => !l.hit).map((l) => l.city.name)
      const clash = clashes(moments, first, end, savedId)
      const held = [
        !plan.start_date && 'No date was settled in the chat, so pick the first day here and then add it.',
        clash.length > 0 && `These dates overlap ${clash.map((m) => `“${m.title}” (${fmtRange(m.start_date, m.end_date)})`).join(' and ')}. Change the first day, or add it anyway.`,
        !stops.length && 'None of the cities could be found on the map. Ask the assistant to use bigger nearby cities.',
        stops.length > 0 && missing.length > 0 && `Not found on the map, so left out: ${missing.join(', ')}. You can add ${missing.length === 1 ? 'it' : 'them'} by hand on the trip page.`,
      ].filter(Boolean) as string[]
      next = { plan, located, savedId, held }
      setBuilt(next)
      // Added straight away when nothing needs a decision from you (a city left out is only a note).
      const clear = plan.start_date && !clash.length && stops.length > 0
      const id = clear ? await add(next, first) : null
      if (id) setBuilt({ ...next, savedId: id })
      setMsgs((list) => [...list, { role: 'model', text: id ? `Done. “${plan.title || 'Your trip'}” is in your trips, with its cities, days and places. You can open it below, or tell me what to change.` : `The plan is ready below, but I have not added it yet: ${held[0]}` }])
    } catch (e) {
      setError(e instanceof AiError ? e.message : 'Gemini could not be reached. Check the connection and try again.')
    } finally {
      setBusy('')
      window.setTimeout(() => input.current?.focus(), 0)
    }
  }

  /** Saves places into an existing trip and shows what was added. */
  const place = async (tripId: string, adds: AiAddition[]): Promise<Merged | null> => {
    const trip = moments.find((m) => m.id === tripId)
    if (!trip) throw new AiError('That trip is no longer in your trips.')
    const result = mergePlaces(trip, adds)
    if (!result.added.length) return { tripId, title: trip.title, added: [], skipped: result.skipped }
    await saveMoment(result.moment)
    say(`${plural(result.added.length, 'place')} added to “${trip.title}”`, calendarOffer(trip.id))
    return { tripId, title: trip.title, added: result.added, skipped: result.skipped }
  }

  /** After a yes to "add these to your existing trip": have the places written out, then add them. */
  const merge = async (history: Msg[], tripId: string) => {
    setBusy('merge')
    setError('')
    try {
      const trip = moments.find((m) => m.id === tripId)
      if (!trip) throw new AiError('That trip is no longer in your trips.')
      const adds = await buildAdditions(history.map(({ role, text: t }) => ({ role, text: t })), ctx, tripLine(trip, 'this trip'))
      const done = await place(tripId, adds)
      if (done?.added.length) {
        setMerged(done)
        setBuilt(null)
      }
      setMsgs((list) => [...list, { role: 'model', text: done?.added.length ? `Done. I added ${plural(done.added.length, 'place')} to “${trip.title}”. Nothing else on the trip changed. You can open it below.` : `Nothing new to add: ${done?.skipped.join(', ') || 'no places came back'}.` }])
    } catch (e) {
      setError(e instanceof AiError ? e.message : e instanceof Error && !/fetch/i.test(e.message) ? e.message : 'Gemini could not be reached. Check the connection and try again.')
    } finally {
      setBusy('')
      window.setTimeout(() => input.current?.focus(), 0)
    }
  }

  const send = async (said: string) => {
    const words = said.trim()
    if (!words || busy) return
    const before = msgs
    const lastModel = [...before].reverse().find((m) => m.role === 'model')
    const history: Msg[] = [...before, { role: 'user', text: words }]
    setMsgs(history)
    setText('')
    setError('')
    // Tapping "Yes, add it" under a proposal needs no second opinion from the model.
    if (lastModel?.confirm && words === YES) {
      const going: Msg[] = [...history, { role: 'model', text: 'Adding it to your trips now.' }]
      setMsgs(going)
      return lastModel.mergeInto ? merge(going, lastModel.mergeInto) : build(going)
    }
    setBusy('chat')
    try {
      const answer = await askPlanner(history.map(({ role, text: t }) => ({ role, text: t })), ctx)
      // A "create" that no proposal came before is treated as the proposal: nothing is made without a yes.
      const create = answer.create && !!lastModel?.confirm
      const confirm = !create && (answer.confirm || answer.create)
      const target = byCode(answer.mergeInto) // an existing trip the proposal adds to, if any
      const going: Msg[] = [...history, { role: 'model', text: answer.reply, confirm, mergeInto: confirm ? target : undefined, suggestions: confirm ? [YES, ...answer.suggestions.filter((t) => !/^yes\b/i.test(t))].slice(0, 4) : answer.suggestions }]
      setMsgs(going)
      if (create) {
        const into = lastModel?.mergeInto ?? target
        return into ? merge(going, into) : build(going)
      }
    } catch (e) {
      setMsgs(before) // take the unanswered message back out, and put its words back in the box
      setText(words)
      setError(e instanceof AiError ? e.message : 'Gemini could not be reached. Check the connection and try again.')
    }
    setBusy('')
    window.setTimeout(() => input.current?.focus(), 0)
  }

  /** "Finalize": no waiting to be asked. Work out what the chat settled, then add it and show the card. */
  const finalize = async () => {
    if (busy || !msgs.some((m) => m.role === 'model')) return
    const lastModel = [...msgs].reverse().find((m) => m.role === 'model')
    const history: Msg[] = [...msgs, { role: 'user', text: 'Finalize this and add it.' }]
    setMsgs(history)
    setError('')
    // A proposal already on the table says what to do; otherwise ask what the conversation settled.
    if (lastModel?.confirm) {
      const going: Msg[] = [...history, { role: 'model', text: 'Adding it to your trips now.' }]
      setMsgs(going)
      return lastModel.mergeInto ? merge(going, lastModel.mergeInto) : build(going)
    }
    setBusy('chat')
    try {
      const verdict = await decideFinal(history.map(({ role, text: t }) => ({ role, text: t })), ctx)
      const into = verdict.action === 'add_to_trip' ? byCode(verdict.trip) : undefined
      if (verdict.action === 'not_ready' || (verdict.action === 'add_to_trip' && !into)) {
        setMsgs([...history, { role: 'model', text: verdict.reply || 'There is not enough to add yet. Tell me where and roughly when, or which day of a trip you mean.' }])
        setBusy('')
        return
      }
      const title = into ? moments.find((m) => m.id === into)?.title : ''
      const going: Msg[] = [...history, { role: 'model', text: into ? `Adding these to “${title}” now.` : 'Putting the trip together now.' }]
      setMsgs(going)
      return into ? merge(going, into) : build(going)
    } catch (e) {
      setMsgs(msgs)
      setError(e instanceof AiError ? e.message : 'Gemini could not be reached. Check the connection and try again.')
      setBusy('')
    }
  }

  const addNow = async () => {
    if (!built) return
    const id = await add(built, start)
    if (id) setBuilt({ ...built, savedId: id })
  }
  const undo = async () => {
    if (!built?.savedId) return
    setSaving(true)
    try {
      await deleteMoment(built.savedId)
      setBuilt({ ...built, savedId: undefined, held: ['Removed from your trips. You can add it again, or keep chatting to change it.'] })
      say('Trip removed')
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Could not remove the trip. Try again.')
    } finally {
      setSaving(false)
    }
  }

  const undoMerge = async () => {
    if (!merged) return
    const trip = moments.find((m) => m.id === merged.tripId)
    if (!trip) return setMerged({ ...merged, undone: true })
    setSaving(true)
    setSaveError('')
    try {
      await saveMoment(unmergePlaces(trip, merged.added))
      setMerged({ ...merged, undone: true })
      say('Places taken back out')
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Could not remove the places. Try again.')
    } finally {
      setSaving(false)
    }
  }

  // A new plan that lands on a trip to the same cities can go into that trip instead of beside it.
  const mergeInstead = useMemo(() => {
    if (!built?.located || built.savedId) return undefined
    const stops = planStops(built.located.filter((l) => l.hit), start)
    if (!stops.length) return undefined
    const names = new Set(stops.map((s) => fold(s.city.name)))
    const trip = clashes(moments, start, stops[stops.length - 1].leave).find((m) => m.cities.some((c) => names.has(fold(c.name))))
    if (!trip) return undefined
    const mine = new Set(trip.cities.map((c) => fold(c.name)))
    const adds: AiAddition[] = stops.filter((s) => mine.has(fold(s.city.name))).flatMap((s) => [...s.days.flatMap((d) => d.places.map((p) => ({ city: s.city.name, date: d.date, name: p.name, kind: p.kind, note: p.note }))), ...s.anyDay.map((p) => ({ city: s.city.name, date: '', name: p.name, kind: p.kind, note: p.note }))])
    if (!adds.length) return undefined
    return {
      title: trip.title,
      run: async () => {
        setSaving(true)
        setSaveError('')
        try {
          const done = await place(trip.id, adds)
          if (done?.added.length) {
            setMerged(done)
            setBuilt(null)
          } else setSaveError(`Nothing new to add: ${done?.skipped.join(', ') || 'these places are already there'}.`)
        } catch (e) {
          setSaveError(e instanceof Error ? e.message : 'Could not add the places. Try again.')
        } finally {
          setSaving(false)
        }
      },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [built, start, moments])

  const bookPlan = useMemo<BookPlan | null>(() => {
    if (!built?.located) return null
    const stops = planStops(built.located.filter((l) => l.hit), start)
    if (!stops.length) return null
    return { start_date: start, end_date: stops[stops.length - 1].leave, flights: [], cities: stops.map((s, i) => ({ name: s.hit!.name, country: s.hit!.country, arrive: s.arrive, leave: s.leave, transports: i > 0 ? [{ mode: s.city.arrive_by }] : [] })) }
  }, [built, start])

  if (!hasKey) {
    return (
      <section className="aichat-off">
        <h2>Chat with AI needs a Gemini key</h2>
        <p>
          The chat runs on Google’s Gemini free tier. Paste a Gemini API key once in <Link to="settings">Settings</Link>
          {ai.shared === 'yes' ? ' and it works for both of you on every device.' : ' on each device.'} The key is never put in the site’s code.
        </p>
      </section>
    )
  }

  const last = msgs[msgs.length - 1]
  const taps = busy ? [] : msgs.length === 0 ? OPENERS : last?.role === 'model' ? last.suggestions ?? [] : []

  return (
    <div className="aiplan">
      <TravelPrefs prefs={prefs} onChange={editPrefs} shared={ai.shared === 'yes'} />

      <section className="aichat" aria-label="Chat with the planning assistant">
        <div className="aichat-log" ref={log} aria-live="polite">
          <div className="bubble-row is-model">
            <span className="bubble-who" aria-hidden="true">
              <Icon name="star" size={16} />
            </span>
            <p className="bubble">{hello}</p>
          </div>
          {msgs.map((m, i) => (
            <div key={i} className={`bubble-row is-${m.role}`}>
              {m.role === 'model' && (
                <span className="bubble-who" aria-hidden="true">
                  <Icon name="star" size={16} />
                </span>
              )}
              <p className={`bubble ${m.confirm ? 'is-proposal' : ''}`}>{m.text}</p>
            </div>
          ))}
          {busy && (
            <div className="bubble-row is-model" aria-label={busy === 'chat' ? 'The assistant is typing' : 'The assistant is working'}>
              <span className="bubble-who" aria-hidden="true">
                <Icon name="star" size={16} />
              </span>
              <p className="bubble bubble-typing">
                <i />
                <i />
                <i />
                {busy === 'build' && <span>Writing out the days and places. This is the slow part, usually under half a minute.</span>}
                {busy === 'merge' && <span>Adding the places to your trip.</span>}
              </p>
            </div>
          )}
        </div>

        {error && <p className="form-error aichat-error" role="alert">{error}</p>}
        {taps.length > 0 && (
          <ul className="aichat-taps" aria-label="Quick replies">
            {taps.map((t) => (
              <li key={t}>
                <button type="button" className={t === YES ? 'is-yes' : ''} onClick={() => send(t)}>
                  {t}
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="aichat-form"
          onSubmit={(e) => {
            e.preventDefault()
            send(text)
          }}
        >
          <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder={last?.confirm ? 'Say yes, or what to change' : built ? 'Ask for a change' : 'Type your answer'} aria-label="Your message" maxLength={600} disabled={!!busy} autoComplete="off" />
          <button type="submit" className="btn" disabled={!!busy || !text.trim()}>
            Send
          </button>
        </form>
        {msgs.some((m) => m.role === 'model') && (
          <div className="aichat-final">
            <button type="button" className="btn" onClick={finalize} disabled={!!busy}>
              <Icon name="check" size={16} /> Finalize and add to trips
            </button>
            <span>Happy with what you’ve talked through? This adds it: a new trip, or places on the trip you’re already on that day.</span>
          </div>
        )}
        <p className="aichat-note">
          Nothing is added or changed in your trips until you say yes. Gemini is sent your messages, your three preferences, and the names, dates and cities of your upcoming trips. Its answers can be wrong, so check opening times and bookings yourself. On the free tier Google may use what you type to improve its products.
          {msgs.length > 0 && (
            <button type="button" className="aichat-reset" onClick={() => { setMsgs([]); setBuilt(null); setMerged(null); setError(''); setSaveError('') }} disabled={!!busy}>
              Start a new chat
            </button>
          )}
        </p>
      </section>

      {built && <PlanCard built={built} start={start} onStart={(d) => { setStart(d); setBuilt({ ...built, held: built.held?.filter((h) => !/^No date|overlap/.test(h)) }) }} onAdd={addNow} onUndo={undo} onEdit={() => onEdit({ ...built.plan, start_date: start })} onMerge={mergeInstead} saving={saving} error={saveError} />}
      {merged && !built && <MergeCard merged={merged} onUndo={undoMerge} saving={saving} error={saveError} />}
      {bookPlan && <BookingLinks plan={bookPlan} open={false} />}
    </div>
  )
}
