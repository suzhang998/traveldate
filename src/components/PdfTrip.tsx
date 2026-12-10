import { useRef, useState } from 'react'
import { useStore } from '../lib/store'
import { go } from '../lib/router'
import { planToMoment, readPlan, type DraftPlan } from '../lib/planParse'
import { fmtRange, plural } from '../lib/util'
import { Icon, Modal } from './ui'

type State = { step: 'reading'; file: string } | { step: 'error'; file: string; message: string } | { step: 'done'; file: string; plan: DraftPlan; id: string; title: string }

/**
 * "From a plan PDF": pick a day-by-day itinerary and it becomes a trip straight away,
 * with its cities, dates, stays, journeys, places and flights. The summary says what was
 * found so the trip can be checked and corrected on its own page.
 */
export function PdfTripButton() {
  const { settings, saveMoment } = useStore()
  const [state, setState] = useState<State | null>(null)
  const picker = useRef<HTMLInputElement>(null)

  const read = async (file: File | undefined) => {
    if (!file) return
    setState({ step: 'reading', file: file.name })
    try {
      const plan = await readPlan(file, { a: settings.name_a, b: settings.name_b })
      const moment = await planToMoment(plan)
      await saveMoment(moment)
      setState({ step: 'done', file: file.name, plan, id: moment.id, title: moment.title })
    } catch (e) {
      setState({ step: 'error', file: file.name, message: e instanceof Error ? e.message : 'That PDF could not be read.' })
    } finally {
      if (picker.current) picker.current.value = ''
    }
  }

  const close = () => setState(null)

  return (
    <>
      <input ref={picker} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => read(e.target.files?.[0])} />
      <button type="button" className="btn btn-quiet" onClick={() => picker.current?.click()} disabled={state?.step === 'reading'}>
        <Icon name="ticket" size={16} /> From a plan PDF
      </button>

      {state && (
        <Modal title={state.step === 'done' ? 'Trip added' : state.step === 'error' ? 'That PDF didn’t work' : 'Reading the plan'} onClose={close}>
          <div className="form">
          <div className="pdftrip">
            <p className="pdftrip-file">{state.file}</p>
            {state.step === 'reading' && <p className="pdftrip-busy" aria-busy="true">Looking for the cities, dates, stays, journeys and places.</p>}
            {state.step === 'error' && <p role="alert">{state.message}</p>}
            {state.step === 'done' && (
              <>
                <p>
                  “{state.title}”, {fmtRange(state.plan.start, state.plan.end > state.plan.start ? state.plan.end : null)}
                  {state.plan.flights.length ? `, with ${plural(state.plan.flights.length, 'flight')}` : ''}.
                </p>
                <ol className="pdftrip-cities">
                  {state.plan.cities.map((c, i) => (
                    <li key={i}>
                      <span className="city-no">{i + 1}</span>
                      <div>
                        <strong>
                          {c.name}, {c.country}
                        </strong>
                        <span>
                          {[fmtRange(c.arrive, c.leave > c.arrive ? c.leave : null), c.stay && `staying at ${c.stay}`, c.rides.length ? plural(c.rides.length, 'journey') : '', c.spots.length ? plural(c.spots.length, 'place') : ''].filter(Boolean).join(', ')}
                        </span>
                      </div>
                    </li>
                  ))}
                </ol>
                {state.plan.undated && <p className="pdftrip-warn">No dates were found in the PDF, so the trip is dated from today. Set the real dates with “Edit” on the trip’s page.</p>}
                {state.plan.guessedAirports.length > 0 && (
                  <p className="pdftrip-warn">The PDF gave no airport codes, so the airports were picked from the city names: {state.plan.guessedAirports.join(', ')}. Correct them under Flights if any is wrong.</p>
                )}
                {state.plan.skipped.length > 0 && (
                  <p className="pdftrip-warn">Left out, because it comes before the first dated day: {state.plan.skipped.join(', ')}.</p>
                )}
                {state.plan.unplaced.length > 0 && (
                  <p className="pdftrip-warn">
                    Could not find on the map: {state.plan.unplaced.join(', ')}. Add {state.plan.unplaced.length === 1 ? 'it' : 'them'} as a city on the trip’s page.
                  </p>
                )}
                <p className="muted">This was read by pattern matching, so check the dates and places. Everything can be edited on the trip’s page.</p>
              </>
            )}
          </div>
          <footer className="form-foot">
            {state.step === 'done' ? (
              <>
                <button type="button" className="btn btn-quiet" onClick={close}>
                  Stay here
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    close()
                    go(`moments/${state.id}`)
                  }}
                >
                  Open the trip
                </button>
              </>
            ) : state.step === 'error' ? (
              <button type="button" className="btn" onClick={close}>
                Close
              </button>
            ) : null}
          </footer>
          </div>
        </Modal>
      )}
    </>
  )
}
