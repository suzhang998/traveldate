import { useState } from 'react'
import { EventsError, SearchError, testEventsKey, testSearchKey } from '../lib/around'
import { useStore } from '../lib/store'

/** One key: paste, check, save, remove. */
function KeyBlock({ label, placeholder, saved, shared, savedNote, okNote, help, test, save }: { label: string; placeholder: string; saved: string; shared: boolean; savedNote: string; okNote: string; help: string; test: (key: string) => Promise<void>; save: (key: string) => Promise<void> }) {
  const [key, setKey] = useState('')
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    const value = key.trim()
    if (!value) return
    setBusy(true)
    setNote(null)
    try {
      await test(value)
      await save(value)
      setKey('')
      setNote({ ok: true, text: okNote })
    } catch (e) {
      setNote({ ok: false, text: e instanceof EventsError || e instanceof SearchError ? e.message : 'The key could not be saved. Check the connection and try again.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="keyblock">
      {saved ? (
        <div className="conn is-ok">
          <span className="conn-dot" aria-hidden="true" />
          <div>
            <strong>
              {label}: {shared ? 'saved for both of you' : 'saved in this browser'}
            </strong>
            <span>
              Ending in {saved.slice(-4)}. {savedNote}
            </span>
            <span className="ai-actions">
              <button
                type="button"
                className="chip-btn chip-btn-line"
                onClick={() => {
                  setNote(null)
                  save('').catch(() => setNote({ ok: false, text: 'The key could not be removed. Check the connection and try again.' }))
                }}
              >
                Remove the key
              </button>
            </span>
          </div>
        </div>
      ) : (
        <form
          className="ai-form"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <label className="field">
            <span>{label}</span>
            <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={placeholder} autoComplete="off" spellCheck={false} />
          </label>
          <button type="submit" className="btn" disabled={busy || !key.trim()}>
            {busy ? 'Checking' : 'Save the key'}
          </button>
        </form>
      )}
      {note && <p className={note.ok ? 'ai-ok' : 'form-error'} role="status">{note.text}</p>}
      <p className="ai-help">{help}</p>
    </div>
  )
}

/** Settings, "Special today": the two optional keys behind the dashboard's top section. */
export function EventsSettings() {
  const { ai, saveEventsKey, saveSearchKey } = useStore()
  const shared = ai.shared === 'yes'
  return (
    <section className="connections" aria-labelledby="events-title">
      <header className="connections-head">
        <div>
          <h2 id="events-title">Special today</h2>
          <p>The top of the dashboard shows the weather and public holidays with no setup. Two free keys add the rest{shared ? '; each is pasted once and works for both of you' : ''}.</p>
        </div>
      </header>
      <KeyBlock
        label="Web search key (Tavily)"
        placeholder="Paste the key that starts with tvly-"
        saved={ai.searchKey}
        shared={shared}
        savedNote="1,000 free searches a month; the dashboard uses two a day per place."
        okNote="The key works. The dashboard can now search for what is happening today."
        help="Finds fireworks, markets, festivals and special dinners. Use this when your Gemini key is on the free plan, which cannot search Google by itself: Tavily finds the pages and Gemini reads them. Free at tavily.com, no card needed."
        test={testSearchKey}
        save={saveSearchKey}
      />
      <KeyBlock
        label="Ticketmaster key"
        placeholder="Paste the Consumer Key"
        saved={ai.eventsKey}
        shared={shared}
        savedNote="5,000 free lookups a day; the dashboard uses one each time it opens."
        okNote="The key works. Today’s ticketed events now show on the dashboard."
        help="Lists concerts, games and shows with tickets on sale. Free at developer.ticketmaster.com: create an account, open “My Apps”, and copy the Consumer Key."
        test={testEventsKey}
        save={saveEventsKey}
      />
      <p className="ai-help">Keep both keys out of the site’s files on GitHub.</p>
    </section>
  )
}
