import { useState } from 'react'
import { EventsError, testEventsKey } from '../lib/around'
import { useStore } from '../lib/store'

/** Settings, "Events near you": where the Ticketmaster key for the dashboard's "Around you today" is pasted. */
export function EventsSettings() {
  const { ai, saveEventsKey } = useStore()
  const saved = ai.eventsKey
  const [key, setKey] = useState('')
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async () => {
    const value = key.trim()
    if (!value) return
    setBusy(true)
    setNote(null)
    try {
      await testEventsKey(value)
      await saveEventsKey(value)
      setKey('')
      setNote({ ok: true, text: 'The key works. Today’s events now show on the dashboard.' })
    } catch (e) {
      setNote({ ok: false, text: e instanceof EventsError ? e.message : 'The key could not be saved. Check the connection and try again.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="connections" aria-labelledby="events-title">
      <header className="connections-head">
        <div>
          <h2 id="events-title">Events near you</h2>
          <p>“Around you today” on the dashboard shows public holidays without any setup. To also list concerts, games and shows nearby, paste a free Ticketmaster key here{ai.shared === 'yes' ? '; it then works for both of you' : ''}.</p>
        </div>
      </header>
      {saved ? (
        <div className="conn is-ok">
          <span className="conn-dot" aria-hidden="true" />
          <div>
            <strong>{ai.shared === 'yes' ? 'A key is saved for both of you' : 'A key is saved in this browser'}</strong>
            <span>Ending in {saved.slice(-4)}. The free allowance is 5,000 lookups a day; the dashboard uses one each time it opens.</span>
            <span className="ai-actions">
              <button
                type="button"
                className="chip-btn chip-btn-line"
                onClick={() => {
                  setNote(null)
                  saveEventsKey('').catch(() => setNote({ ok: false, text: 'The key could not be removed. Check the connection and try again.' }))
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
            save()
          }}
        >
          <label className="field">
            <span>Ticketmaster key</span>
            <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste the Consumer Key" autoComplete="off" spellCheck={false} />
          </label>
          <button type="submit" className="btn" disabled={busy || !key.trim()}>
            {busy ? 'Checking' : 'Save the key'}
          </button>
        </form>
      )}
      {note && <p className={note.ok ? 'ai-ok' : 'form-error'} role="status">{note.text}</p>}
      <p className="ai-help">Get one free at developer.ticketmaster.com: create an account, open “My Apps”, and copy the Consumer Key of the app it made for you. Keep it out of the site’s files on GitHub.</p>
    </section>
  )
}
