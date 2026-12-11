import { useEffect, useMemo, useRef, useState } from 'react'
import { AiError, PREF_QUESTIONS, askPlanner, type AiPlan, type AiTurn } from '../lib/ai'
import { locatePlan, planStops, toDraft, type Located } from '../lib/aiPlan'
import type { BookPlan } from '../lib/bookingLinks'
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
  plan?: AiPlan | null
  located?: Located[]
  suggestions?: string[]
}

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

/** The plan the chat has arrived at: route map, dates, and each city's places under their days. */
function PlanCard({ plan, located, start, onStart, onCreate, onEdit, saving, error }: { plan: AiPlan; located: Located[] | undefined; start: string; onStart: (d: string) => void; onCreate: () => void; onEdit: () => void; saving: boolean; error: string }) {
  // Until the cities are found on the map every one is listed; after that, only the ones that can go on the trip.
  const stops = useMemo(() => planStops(located ? located.filter((l) => l.hit) : plan.cities.map((city) => ({ city, hit: null })), start), [located, plan, start])
  const end = stops.length ? stops[stops.length - 1].leave : start
  const missing = located ? located.filter((l) => !l.hit).map((l) => l.city.name) : []
  const places = stops.reduce((n, c) => n + c.city.places.length, 0)
  return (
    <article className="plancard" aria-label="The plan so far">
      <header className="plancard-head">
        <div className="plancard-title">
          <p className="plancard-kicker">The plan so far</p>
          <h3>{plan.title || 'Your trip'}</h3>
          <p className="plancard-sum">
            {plural(daysBetween(start, end) + 1, 'day')}, {plural(stops.length, 'city', 'cities')}, {plural(places, 'place')}
          </p>
          <label className="plancard-date">
            <span>First day</span>
            <input type="date" value={start} onChange={(e) => e.target.value && onStart(e.target.value)} />
          </label>
          <p className="plancard-range">{fmtRange(start, end)}</p>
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

      {missing.length > 0 && <p className="plancard-note">Not found on the map, so left out when the trip is created: {missing.join(', ')}. You can add {missing.length === 1 ? 'it' : 'them'} by hand afterwards.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="plancard-foot">
        <button type="button" className="btn" onClick={onCreate} disabled={saving || !located || located.every((l) => !l.hit)}>
          {saving ? 'Creating the trip' : 'Create this trip'}
        </button>
        <button type="button" className="btn btn-quiet" onClick={onEdit} disabled={saving}>
          Edit by hand first
        </button>
        <span className="muted">Not right yet? Keep chatting and the plan updates.</span>
      </footer>
    </article>
  )
}

/**
 * Planning by chat. You answer the assistant's questions, it proposes a plan, you ask for
 * changes, and "Create this trip" saves the result as a trip with its cities, days and places.
 */
export function AiChat({ onEdit }: { onEdit: (plan: AiPlan) => void }) {
  const { settings, saveMoment, say, ai, saveAiPrefs } = useStore()
  const hasKey = !!ai.key
  const [prefs, setPrefs] = useState(ai.prefs)
  const unsaved = useRef<string[] | null>(null) // preferences typed here and not yet saved
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [start, setStart] = useState(addDays(todayStr(), 30))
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

  const lastPlanAt = msgs.reduce((at, m, i) => (m.plan ? i : at), -1)
  const live = lastPlanAt >= 0 ? msgs[lastPlanAt] : null
  const facts = `Today is ${todayStr()}. The travellers are ${settings.name_a} and ${settings.name_b}.${settings.home_place ? ` They live in ${settings.home_place}.` : ''}`
  const filled = prefs.filter((p) => p.trim())
  const hello = filled.length
    ? `Hi ${settings.name_a} and ${settings.name_b}! I’ll plan around what you told me: ${filled.join('; ')}. Where are you thinking of going?`
    : `Hi ${settings.name_a} and ${settings.name_b}! Tell me where you’re thinking of going, or what kind of trip you’re in the mood for. Filling in your three preferences above helps me get it right.`

  const send = async (said: string) => {
    const words = said.trim()
    if (!words || busy) return
    const history: Msg[] = [...msgs, { role: 'user', text: words }]
    setMsgs(history)
    setText('')
    setBusy(true)
    setError('')
    try {
      const answer = await askPlanner(history.map(({ role, text: t }) => ({ role, text: t })), facts, prefs, live?.plan ?? null)
      const at = history.length
      setMsgs([...history, { role: 'model', text: answer.reply, plan: answer.plan, suggestions: answer.suggestions }])
      if (answer.plan) {
        if (answer.plan.start_date) setStart(answer.plan.start_date)
        setSaveError('')
        locatePlan(answer.plan)
          .then((located) => setMsgs((list) => list.map((m, i) => (i === at ? { ...m, located } : m))))
          .catch(() => setMsgs((list) => list.map((m, i) => (i === at ? { ...m, located: answer.plan!.cities.map((city) => ({ city, hit: null })) } : m))))
      }
    } catch (e) {
      setMsgs(msgs) // take the unanswered message back out, and put its words back in the box
      setText(words)
      setError(e instanceof AiError ? e.message : 'Gemini could not be reached. Check the connection and try again.')
    } finally {
      setBusy(false)
      window.setTimeout(() => input.current?.focus(), 0)
    }
  }

  const create = async () => {
    if (!live?.plan || !live.located) return
    setSaving(true)
    setSaveError('')
    try {
      const moment = await planToMoment(toDraft(live.plan, live.located, start))
      await saveMoment(moment)
      say('Trip created from your chat')
      go(`moments/${moment.id}`)
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Could not save the trip. Try again.')
      setSaving(false)
    }
  }

  const bookPlan = useMemo<BookPlan | null>(() => {
    if (!live?.located) return null
    const stops = planStops(live.located.filter((l) => l.hit), start)
    if (!stops.length) return null
    return { start_date: start, end_date: stops[stops.length - 1].leave, flights: [], cities: stops.map((s, i) => ({ name: s.hit!.name, country: s.hit!.country, arrive: s.arrive, leave: s.leave, transports: i > 0 ? [{ mode: s.city.arrive_by }] : [] })) }
  }, [live, start])

  if (!hasKey) {
    return (
      <section className="aichat-off">
        <h2>Chat with AI needs a Gemini key</h2>
        <p>
          The chat runs on Google’s Gemini free tier. Paste a Gemini API key once in <Link to="settings">Settings</Link>{ai.shared === 'yes' ? ' and it works for both of you on every device.' : ' on each device.'} The key is never put in the site’s code.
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
              <div className="bubble-stack">
                <p className="bubble">{m.text}</p>
                {m.plan && (
                  <p className="bubble-plan">
                    <Icon name="pin" size={14} /> {i === lastPlanAt ? 'Plan updated below' : 'An earlier version of the plan'}: {m.plan.cities.map((c) => `${c.name} (${plural(c.nights, 'night')})`).join(', ')}
                  </p>
                )}
              </div>
            </div>
          ))}
          {busy && (
            <div className="bubble-row is-model" aria-label="The assistant is typing">
              <span className="bubble-who" aria-hidden="true">
                <Icon name="star" size={16} />
              </span>
              <p className="bubble bubble-typing">
                <i />
                <i />
                <i />
              </p>
            </div>
          )}
        </div>

        {error && <p className="form-error aichat-error" role="alert">{error}</p>}
        {taps.length > 0 && (
          <ul className="aichat-taps" aria-label="Quick replies">
            {taps.map((t) => (
              <li key={t}>
                <button type="button" onClick={() => send(t)}>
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
          <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder={live ? 'Ask for a change, or say it looks good' : 'Type your answer'} aria-label="Your message" maxLength={600} disabled={busy} autoComplete="off" />
          <button type="submit" className="btn" disabled={busy || !text.trim()}>
            Send
          </button>
        </form>
        <p className="aichat-note">
          Answers come from Gemini and can be wrong, so check opening times and bookings yourself. On the free tier Google may use what you type to improve its products: keep booking references and personal details out of the chat.
          {msgs.length > 0 && (
            <button type="button" className="aichat-reset" onClick={() => { setMsgs([]); setError('') }} disabled={busy}>
              Start a new chat
            </button>
          )}
        </p>
      </section>

      {live?.plan && <PlanCard plan={live.plan} located={live.located} start={start} onStart={setStart} onCreate={create} onEdit={() => onEdit({ ...live.plan!, start_date: start })} saving={saving} error={saveError} />}
      {bookPlan && <BookingLinks plan={bookPlan} open={false} />}
    </div>
  )
}
