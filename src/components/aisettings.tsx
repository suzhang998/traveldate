import { useState } from 'react'
import { AiError, getAiKey, getAiModel, listModels, setAiKey } from '../lib/ai'

/** Settings, "Planning assistant": where the Gemini API key is pasted, checked and removed. */
export function AiSettings() {
  const [saved, setSaved] = useState(() => getAiKey())
  const [key, setKey] = useState('')
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const check = async (value: string) => {
    setBusy(true)
    setNote(null)
    try {
      const models = await listModels(value)
      setNote(models.length ? { ok: true, text: `The key works. The assistant will use ${models[0]}.` } : { ok: false, text: 'The key works, but it has no Gemini text model available.' })
      return models.length > 0
    } catch (e) {
      setNote({ ok: false, text: e instanceof AiError ? e.message : 'Google could not be reached from this device. Check the connection and try again.' })
      return false
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    const value = key.trim()
    if (!value) return
    if (await check(value)) {
      setAiKey(value)
      setSaved(value)
      setKey('')
    }
  }

  return (
    <section className="connections" aria-labelledby="ai-title">
      <header className="connections-head">
        <div>
          <h2 id="ai-title">Planning assistant</h2>
          <p>“Use AI to plan” in the Planner runs on Google’s Gemini. Paste a Gemini API key here to switch it on for this device.</p>
        </div>
      </header>

      {saved ? (
        <div className="conn is-ok">
          <span className="conn-dot" aria-hidden="true" />
          <div>
            <strong>A key is saved in this browser</strong>
            <span>
              Ending in {saved.slice(-4)}
              {getAiModel() ? `, using ${getAiModel()}` : ''}. It is not stored on the site or in your database.
            </span>
            <span className="ai-actions">
              <button type="button" className="chip-btn chip-btn-line" onClick={() => check(saved)} disabled={busy}>
                {busy ? 'Checking' : 'Check the key'}
              </button>
              <button
                type="button"
                className="chip-btn chip-btn-line"
                onClick={() => {
                  setAiKey('')
                  setSaved('')
                  setNote(null)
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
            <span>Gemini API key</span>
            <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste the key from Google AI Studio" autoComplete="off" spellCheck={false} />
          </label>
          <button type="submit" className="btn" disabled={busy || !key.trim()}>
            {busy ? 'Checking' : 'Save the key'}
          </button>
        </form>
      )}
      {note && <p className={note.ok ? 'ai-ok' : 'form-error'} role="status">{note.text}</p>}
      <p className="ai-help">
        Get a free key at aistudio.google.com (“Get API key”). Each of you pastes it once on each device you use. Do not put this key in the site’s files on GitHub: anything there is public, and Google blocks Gemini keys it finds published.
      </p>
    </section>
  )
}
