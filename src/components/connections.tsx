import { useState } from 'react'
import { useStore } from '../lib/store'
import { GOOGLE_KEY, megabytes, probe, SERVICES, STORAGE_LIMIT_GB, type ProbeResult } from '../lib/services'
import { plural } from '../lib/util'

/**
 * Settings, "Connections": what the site is plugged into and whether each part answers
 * from this device right now. Useful after going live, and when something looks empty.
 */
export function Connections() {
  const { mode, user, sync, media } = useStore()
  const [results, setResults] = useState<Record<string, ProbeResult | 'checking'>>({})
  const [busy, setBusy] = useState(false)

  const check = async () => {
    setBusy(true)
    setResults(Object.fromEntries(SERVICES.map((s) => [s.id, 'checking' as const])))
    await Promise.all(SERVICES.map(async (s) => {
      const r = await probe(s)
      setResults((old) => ({ ...old, [s.id]: r }))
    }))
    setBusy(false)
  }

  const used = media.reduce((n, m) => n + (m.bytes || 0), 0)
  const limit = STORAGE_LIMIT_GB * 1024 ** 3
  const share = Math.min(1, used / limit)
  const unsized = media.filter((m) => !m.bytes).length
  const photos = media.filter((m) => m.kind === 'photo').length
  const live = mode === 'supabase'

  return (
    <section className="connections" aria-labelledby="connections-title">
      <header className="connections-head">
        <div>
          <h2 id="connections-title">Connections</h2>
          <p>What the site is plugged into. “Check now” asks each service for a tiny answer from this device.</p>
        </div>
        <button type="button" className="btn btn-quiet" onClick={check} disabled={busy}>
          {busy ? 'Checking' : 'Check now'}
        </button>
      </header>

      <ul className="conn-list">
        <li className={`conn ${live ? 'is-ok' : 'is-off'}`}>
          <span className="conn-dot" aria-hidden="true" />
          <div>
            <strong>Database and sign-in</strong>
            <span>{live ? `Supabase, signed in as ${user?.email ?? 'you'}` : 'Not connected: demo mode, nothing is saved. Add the two Supabase values to go live.'}</span>
          </div>
        </li>
        <li className={`conn ${sync === 'live' ? 'is-ok' : 'is-off'}`}>
          <span className="conn-dot" aria-hidden="true" />
          <div>
            <strong>Live sync between you two</strong>
            <span>
              {sync === 'live'
                ? 'On. What one of you adds shows up for the other within a second or two.'
                : live
                  ? 'Not connected right now. Changes still arrive when the page is reopened. If this stays off, run supabase/schema.sql again (section 5 switches it on).'
                  : 'Starts working once the database is connected.'}
            </span>
          </div>
        </li>
        <li className={`conn ${live ? (share > 0.9 ? 'is-bad' : 'is-ok') : 'is-off'}`}>
          <span className="conn-dot" aria-hidden="true" />
          <div>
            <strong>Photos and videos</strong>
            <span>
              {live ? `${megabytes(used)} of ${STORAGE_LIMIT_GB} GB used` : 'Kept in this browser tab only while in demo mode'}, {plural(photos, 'photo')} and {plural(media.length - photos, 'video')}
              {live && unsized > 0 ? `. ${plural(unsized, 'older file')} added before sizes were recorded ${unsized === 1 ? 'is' : 'are'} not counted.` : '.'}
            </span>
            {live && (
              <span className="conn-meter" role="img" aria-label={`${Math.round(share * 100)}% of storage used`}>
                <span style={{ width: `${Math.max(1, share * 100)}%` }} />
              </span>
            )}
          </div>
        </li>
        <li className={`conn ${GOOGLE_KEY ? 'is-ok' : 'is-off'}`}>
          <span className="conn-dot" aria-hidden="true" />
          <div>
            <strong>Hotel pictures</strong>
            <span>{GOOGLE_KEY ? 'Google Places key is set. A stay with a hotel name gets its picture from Google Maps.' : 'Google Places is not set up (optional). Stays use your own photo, or Wikipedia for well-known hotels. DEPLOY.md has the steps.'}</span>
          </div>
        </li>
        {SERVICES.map((s) => {
          const r = results[s.id]
          const state = !r ? '' : r === 'checking' ? 'is-wait' : r.ok ? 'is-ok' : 'is-bad'
          return (
            <li key={s.id} className={`conn ${state}`}>
              <span className="conn-dot" aria-hidden="true" />
              <div>
                <strong>{s.name}</strong>
                <span>
                  {s.provider}. {s.terms}.
                </span>
                <span className="conn-result" role="status">{!r ? 'Not checked yet' : r === 'checking' ? 'Checking' : r.detail}</span>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
