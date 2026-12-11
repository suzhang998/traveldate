import { useState } from 'react'
import { AiError, getAiModel, listModels } from '../lib/ai'
import { useStore } from '../lib/store'

/** Settings, "Planning assistant": where the Gemini API key is pasted, checked and removed. */
export function AiSettings() {
  const { ai, saveAiKey } = useStore()
  const saved = ai.key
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
    if (!(await check(value))) return
    try {
      await saveAiKey(value)
      setKey('')
    } catch {
      setNote({ ok: false, text: 'The key works, but it could not be saved to your database. Check the connection and try again.' })
    }
  }

  return (
    <section className="connections" aria-labelledby="ai-title">
      <header className="connections-head">
        <div>
          <h2 id="ai-title">Planning assistant</h2>
          <p>“Use AI to plan” in the Planner runs on Google’s Gemini. {ai.shared === 'yes' ? 'Paste a Gemini API key here once and it works for both of you, on every device you sign in on.' : 'Paste a Gemini API key here to switch it on for this device.'}</p>
        </div>
      </header>

      {saved ? (
        <div className="conn is-ok">
          <span className="conn-dot" aria-hidden="true" />
          <div>
            <strong>{ai.shared === 'yes' ? 'A key is saved for both of you' : 'A key is saved in this browser'}</strong>
            <span>
              Ending in {saved.slice(-4)}
              {getAiModel() ? `, using ${getAiModel()}` : ''}. {ai.shared === 'yes' ? 'It is kept in your private database, where only your two sign-ins can read it, and never in the site’s code.' : 'It is not stored on the site or in your database.'}
            </span>
            <span className="ai-actions">
              <button type="button" className="chip-btn chip-btn-line" onClick={() => check(saved)} disabled={busy}>
                {busy ? 'Checking' : 'Check the key'}
              </button>
              <button
                type="button"
                className="chip-btn chip-btn-line"
                onClick={() => {
                  setNote(null)
                  saveAiKey('').catch(() => setNote({ ok: false, text: 'The key could not be removed from your database. Check the connection and try again.' }))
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
        Get a free key at aistudio.google.com (“Get API key”). {ai.shared === 'yes' ? 'One of you pastes it once; removing it here removes it for both.' : ai.shared === 'no-table' ? 'For now it is kept on this device only. To share it between both of you, run the short “shared settings” SQL from DEPLOY.md in Supabase, then reload.' : 'Each of you pastes it once on each device you use.'} Do not put this key in the site’s files on GitHub: anything there is public, and Google blocks Gemini keys it finds published.
      </p>
    </section>
  )
}
