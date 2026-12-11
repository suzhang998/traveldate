import { useEffect, useRef, useState } from 'react'
import { AiError, askPlanner, getAiKey, type AiPlan, type AiTurn } from '../lib/ai'
import { Icon, Link } from './ui'
import { plural } from '../lib/util'

interface Msg extends AiTurn {
  plan?: AiPlan | null
  applied?: boolean
}

const STARTERS = ['Five days in Portugal in May, food and viewpoints', 'A long weekend somewhere warm in February', 'Ten days in Japan for first-timers, by train']

const summary = (p: AiPlan) => `${p.cities.map((c) => `${c.name} (${plural(c.nights, 'night')})`).join(', ')}, ${plural(p.cities.reduce((n, c) => n + c.places.length, 0), 'place')}`

/**
 * The planning chat. You describe the trip, Gemini answers and proposes a plan, and "Put it in
 * the planner" fills the form, where everything can still be changed by hand before creating.
 */
export function AiChat({ facts, current, onApply }: { facts: string; current: AiPlan | null; onApply: (plan: AiPlan) => Promise<string[]> }) {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [hasKey] = useState(() => !!getAiKey())
  const log = useRef<HTMLDivElement>(null)

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight })
  }, [msgs, busy])

  const send = async (said: string) => {
    const words = said.trim()
    if (!words || busy) return
    const history: Msg[] = [...msgs, { role: 'user', text: words }]
    setMsgs(history)
    setText('')
    setBusy(true)
    setError('')
    try {
      const answer = await askPlanner(history.map(({ role, text: t }) => ({ role, text: t })), facts, current)
      setMsgs([...history, { role: 'model', text: answer.reply, plan: answer.plan }])
    } catch (e) {
      setError(e instanceof AiError ? e.message : 'Gemini could not be reached. Check the connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  const apply = async (i: number) => {
    const plan = msgs[i].plan
    if (!plan) return
    const missing = await onApply(plan)
    setMsgs((list) => list.map((m, k) => (k === i ? { ...m, applied: true } : m)))
    if (missing.length) setError(`Not found on the map, so left out: ${missing.join(', ')}. Add ${missing.length === 1 ? 'it' : 'them'} by hand with the city search.`)
  }

  if (!hasKey) {
    return (
      <section className="aichat is-off">
        <h2>Plan with AI</h2>
        <p>
          This uses Google’s Gemini on its free tier. It needs a Gemini API key, which you paste once in <Link to="settings">Settings</Link> on each device. The key stays in that browser and is never put in the site’s code.
        </p>
      </section>
    )
  }

  return (
    <section className="aichat" aria-label="Plan with AI">
      <div className="aichat-log" ref={log} aria-live="polite">
        {msgs.length === 0 && (
          <div className="aichat-empty">
            <p>Say where, when and what you like. I’ll propose cities, nights and places by day, and you decide what goes in the planner.</p>
            <ul>
              {STARTERS.map((s) => (
                <li key={s}>
                  <button type="button" className="chip-btn chip-btn-line" onClick={() => send(s)}>
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`aichat-msg is-${m.role}`}>
            <p>{m.text}</p>
            {m.plan && (
              <div className="aichat-plan">
                <span>{summary(m.plan)}</span>
                <button type="button" className="btn" onClick={() => apply(i)} disabled={m.applied}>
                  {m.applied ? 'In the planner' : 'Put it in the planner'}
                </button>
              </div>
            )}
          </div>
        ))}
        {busy && (
          <div className="aichat-msg is-model is-wait" aria-busy="true">
            <p>Thinking</p>
          </div>
        )}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <form
        className="aichat-form"
        onSubmit={(e) => {
          e.preventDefault()
          send(text)
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={msgs.length ? 'Ask for a change, or a question about the trip' : 'Where do you want to go?'} aria-label="Message to the planning assistant" maxLength={600} disabled={busy} />
        <button type="submit" className="btn" disabled={busy || !text.trim()}>
          <Icon name="right" size={16} /> Send
        </button>
      </form>
      <p className="aichat-note">Answers come from Gemini and can be wrong: check opening times and bookings yourself. On the free tier Google may use what you type to improve its products, so keep booking references and personal details out of the chat.</p>
    </section>
  )
}
