import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react'
import type { Media, Moment } from '../lib/types'
import { useStore } from '../lib/store'
import { AiError, readWrittenPage } from '../lib/ai'
import { buildBook, longDate, type JournalEntry, type Page } from '../lib/journal'
import { go } from '../lib/router'
import { fmtRange, nowIso, plural, todayStr, uid } from '../lib/util'
import { Icon, Link, Modal } from '../components/ui'
import { Uploader } from '../components/Uploader'
import { tripPicture } from './Moments'

/** The demo preview is one file with no network: reading a page is shown with a sample instead. */
const OFFLINE = import.meta.env.MODE === 'singlefile'


/* ───────── One page of the book ───────── */

function Prints({ photos, tilt = true }: { photos: Media[]; tilt?: boolean }) {
  if (!photos.length) return null
  return (
    <div className={`jprints jprints-${Math.min(photos.length, 4)} ${tilt ? 'is-tilted' : ''}`}>
      {photos.map((x) => (
        <figure key={x.id}>
          <img src={x.thumb_url || x.url} alt={x.caption || ''} loading="lazy" />
          {x.caption && <figcaption>{x.caption}</figcaption>}
        </figure>
      ))}
    </div>
  )
}

function PageFace({ page, n, side }: { page: Page; n: number; side: 'left' | 'right' }) {
  const folio = page.kind === 'cover' || page.kind === 'end' || page.kind === 'blank' ? null : <span className={`jfolio jfolio-${side}`}>{n}</span>
  if (page.kind === 'blank') return <div className="jpage jpage-blank" />
  if (page.kind === 'cover') {
    return (
      <div className="jpage jpage-cover">
        {page.image && <img src={page.image} alt="" />}
        <div className="jcover-text">
          <p className="jcover-kicker">Our journal</p>
          <h3>{page.title}</h3>
          <p className="jcover-meta">{page.place}</p>
          <p className="jcover-meta">{page.range}</p>
        </div>
      </div>
    )
  }
  if (page.kind === 'end') {
    return (
      <div className="jpage jpage-end">
        <div>
          {page.lines.map((l, i) => (
            <p key={i} className={i === 0 ? 'jend-names' : ''}>
              {l}
            </p>
          ))}
        </div>
      </div>
    )
  }
  if (page.kind === 'story') {
    return (
      <div className="jpage jpage-text">
        {page.heading && <h3 className="jhead">{page.heading}</h3>}
        {page.epigraph && <p className="jepigraph">{page.epigraph}</p>}
        <div className={`jbody ${page.heading ? 'has-cap' : ''}`}>
          {page.paras.map((t, i) => (
            <p key={i}>{t}</p>
          ))}
        </div>
        {folio}
      </div>
    )
  }
  if (page.kind === 'entry') {
    return (
      <div className="jpage jpage-text jpage-entry">
        {page.first && (
          <header className="jentry-head">
            <p className="jdate">{longDate(page.date)}</p>
            {page.title && <h3 className="jhead">{page.title}</h3>}
          </header>
        )}
        <Prints photos={page.photos} />
        <div className={`jbody ${page.first ? 'has-cap' : ''}`}>
          {page.paras.map((t, i) => (
            <p key={i}>{t}</p>
          ))}
        </div>
        {page.first && page.scanned && <p className="jscan-note">Typeset from a handwritten page</p>}
        {folio}
      </div>
    )
  }
  if (page.kind === 'city') {
    return (
      <div className="jpage jpage-text jpage-city">
        <p className="jcity-n">{page.n}</p>
        <h3 className="jhead jhead-big">{page.name}</h3>
        <p className="jdate">{[page.country, page.range].filter(Boolean).join(', ')}</p>
        {page.places.length > 0 && (
          <ul className="jplaces">
            {page.places.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        )}
        <Prints photos={page.photos} />
        {folio}
      </div>
    )
  }
  return (
    <div className="jpage jpage-text jpage-photos">
      {page.heading && <h3 className="jhead">{page.heading}</h3>}
      <Prints photos={page.photos} tilt={false} />
      {folio}
    </div>
  )
}

/* ───────── The book: leaves that turn ───────── */

function useWide() {
  const q = '(min-width: 760px)'
  const [wide, setWide] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const m = window.matchMedia(q)
    const on = () => setWide(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return wide
}

/**
 * A book of pages. On a wide screen it lies open as a spread and each leaf carries two pages,
 * front and back; on a phone it shows one page at a time. Either way a leaf turns about the spine.
 */
function Book({ pages: given, jump }: { pages: Page[]; jump: { page: number; n: number } | null }) {
  const wide = useWide()
  const per = wide ? 2 : 1
  // As a spread the back cover has to be the back of the last leaf, so an odd count gets a blank page before it.
  const pages = useMemo(() => (wide && given.length % 2 === 1 ? [...given.slice(0, -1), { kind: 'blank' } as Page, given[given.length - 1]] : given), [given, wide])
  const leaves = useMemo(() => {
    const out: { front: number; back: number | null }[] = []
    for (let i = 0; i < pages.length; i += per) out.push({ front: i, back: per === 2 && i + 1 < pages.length ? i + 1 : null })
    return out
  }, [pages.length, per])
  const max = wide ? leaves.length : leaves.length - 1
  const [at, setAt] = useState(0)
  const [turning, setTurning] = useState<number[]>([])
  const timer = useRef(0)

  const turnTo = useCallback(
    (next: number) => {
      setAt((now) => {
        const to = Math.max(0, Math.min(max, next))
        if (to !== now) {
          const moved: number[] = []
          for (let i = Math.min(now, to); i < Math.max(now, to); i++) moved.push(i)
          setTurning(moved)
          window.clearTimeout(timer.current)
          timer.current = window.setTimeout(() => setTurning([]), 800)
        }
        return to
      })
    },
    [max],
  )
  useEffect(() => () => window.clearTimeout(timer.current), [])
  // A different book, or a different layout: back to a valid place.
  useEffect(() => setAt((now) => Math.min(now, max)), [max])
  // Only a jump asked for while this book is open counts, not one left over from the last book.
  const seenJump = useRef(jump?.n)
  useEffect(() => {
    if (!jump || jump.n === seenJump.current) return
    seenJump.current = jump.n
    turnTo(wide ? Math.ceil(jump.page / 2) : jump.page)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump?.n])

  const down = useRef<{ x: number; y: number } | null>(null)
  const onDown = (e: ReactPointerEvent) => (down.current = { x: e.clientX, y: e.clientY })
  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const from = down.current
    down.current = null
    if (!from) return
    const dx = e.clientX - from.x
    const dy = e.clientY - from.y
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) return turnTo(at + (dx < 0 ? 1 : -1))
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
      const box = e.currentTarget.getBoundingClientRect()
      turnTo(at + ((e.clientX - box.left) / box.width > (wide ? 0.5 : 0.35) ? 1 : -1))
    }
  }

  const shown = wide ? [at * 2 - 1, at * 2].filter((i) => i >= 0 && i < pages.length) : [at]
  const last = pages.length - 2 // the last numbered page: the covers are not counted
  const label = shown[0] === 0 ? 'Cover' : shown[0] === pages.length - 1 ? 'Back cover' : shown.length === 2 && shown[1] <= last ? `Pages ${shown[0]} and ${shown[1]} of ${last}` : `Page ${shown[0]} of ${last}`

  return (
    <div className="jstage">
      <div
        className={`jbook ${wide ? 'is-spread' : 'is-single'} ${wide && at === 0 ? 'is-shut-front' : ''} ${wide && at === leaves.length ? 'is-shut-back' : ''}`}
        tabIndex={0}
        role="group"
        aria-label={`Journal. ${label}. Use the left and right arrow keys to turn pages.`}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') turnTo(at + 1)
          else if (e.key === 'ArrowLeft') turnTo(at - 1)
          else if (e.key === 'Home') turnTo(0)
          else if (e.key === 'End') turnTo(max)
        }}
        onPointerDown={onDown}
        onPointerUp={onUp}
        onPointerCancel={() => (down.current = null)}
      >
        {leaves.map((leaf, i) => {
          const flipped = i < at
          const near = Math.abs(i - at) <= 2 || turning.includes(i)
          return (
            <div key={i} className={`jleaf ${flipped ? 'is-flipped' : ''} ${turning.includes(i) ? 'is-turning' : ''}`} style={{ zIndex: turning.includes(i) ? leaves.length + 2 : flipped ? i + 1 : leaves.length - i }} aria-hidden={wide ? i < at - 1 || i > at : i !== at}>
              <div className="jface jface-front">{near ? <PageFace page={pages[leaf.front]} n={leaf.front} side="right" /> : <div className="jpage jpage-blank" />}</div>
              <div className="jface jface-back">{near && leaf.back !== null ? <PageFace page={pages[leaf.back]} n={leaf.back} side="left" /> : <div className="jpage jpage-blank" />}</div>
            </div>
          )
        })}
      </div>
      <div className="jturn">
        <button type="button" className="icon-btn" onClick={() => turnTo(at - 1)} disabled={at === 0} aria-label="Previous page">
          <Icon name="left" />
        </button>
        <span role="status">{label}</span>
        <button type="button" className="icon-btn" onClick={() => turnTo(at + 1)} disabled={at === max} aria-label="Next page">
          <Icon name="right" />
        </button>
      </div>
    </div>
  )
}

/* ───────── Writing an entry ───────── */

const SAMPLE_SCAN = 'Sample of a page read from handwriting (the demo has no connection, so nothing was really read).\n\nWoke before the alarm. The street below was already loud with deliveries and somebody singing. We took the long way to breakfast and did not regret it.\n\nNote to self: go back to the place with the blue door.'

function EntryForm({ moment, entry, startWithScan, onClose }: { moment: Moment; entry?: JournalEntry; startWithScan?: boolean; onClose: (saved?: JournalEntry) => void }) {
  const { media, saveJournal, deleteJournal, upload, say, ai } = useStore()
  const end = moment.end_date ?? moment.start_date
  const [date, setDate] = useState(entry?.date ?? (todayStr() >= moment.start_date && todayStr() <= end ? todayStr() : moment.start_date))
  const [title, setTitle] = useState(entry?.title ?? '')
  const [text, setText] = useState(entry?.text ?? '')
  const [picked, setPicked] = useState<string[]>(entry?.photo_ids ?? [])
  const [scanned, setScanned] = useState(!!entry?.scanned)
  const [reading, setReading] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [pagePic, setPagePic] = useState('')
  const [pageFile, setPageFile] = useState<File | null>(null)
  const [keepPage, setKeepPage] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const photos = useMemo(() => media.filter((x) => x.moment_id === moment.id && x.kind === 'photo'), [media, moment.id])
  const canRead = OFFLINE || !!ai.key

  useEffect(() => {
    if (startWithScan && canRead) picker.current?.click()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => () => void (pagePic && URL.revokeObjectURL(pagePic)), [pagePic])

  const read = async (file?: File) => {
    if (!file) return
    setError('')
    setNote('')
    setReading(true)
    setPagePic(URL.createObjectURL(file))
    setPageFile(file)
    try {
      const got = OFFLINE ? await new Promise<string>((r) => window.setTimeout(() => r(SAMPLE_SCAN), 900)) : await readWrittenPage(file)
      let body = got
      // A short first line with more below it is the page's own heading.
      const [first, ...rest] = got.split('\n')
      if (!title.trim() && first.trim().length <= 60 && rest.join('').trim()) {
        setTitle(first.trim())
        body = rest.join('\n').trim()
      }
      setText((t) => (t.trim() ? `${t.trim()}\n\n${body}` : body))
      setScanned(true)
      setNote(`Read ${plural(body.split(/\s+/).filter(Boolean).length, 'word')} from the page. Check them against the photo${/\[\?\]/.test(body) ? '; [?] marks a word that could not be read' : ''}.`)
    } catch (e) {
      setError(e instanceof AiError ? e.message : 'The page could not be read. Check the connection and try again.')
    } finally {
      setReading(false)
      if (picker.current) picker.current.value = ''
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim() && !picked.length) return setError('Write something or pick a photo first.')
    setSaving(true)
    setError('')
    try {
      let ids = picked
      if (keepPage && pageFile) {
        const { added } = await upload([pageFile], { moment_id: moment.id }, () => {})
        ids = [...ids, ...added.map((x) => x.id)].slice(0, 4)
      }
      const saved: JournalEntry = { id: entry?.id ?? uid(), moment_id: moment.id, date, title: title.trim(), text: text.trim(), photo_ids: ids, ...(scanned ? { scanned: true } : {}), updated_at: nowIso() }
      await saveJournal(saved)
      say(entry ? 'Entry saved' : 'Entry added to the journal')
      onClose(saved)
    } catch {
      setError('The entry could not be saved. Check the connection and try again.')
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!entry) return
    setSaving(true)
    try {
      await deleteJournal(entry.id)
      say('Entry removed')
      onClose()
    } catch {
      setError('The entry could not be removed. Check the connection and try again.')
      setSaving(false)
    }
  }

  return (
    <Modal title={entry ? 'Edit journal entry' : 'Write in the journal'} onClose={() => onClose()} wide>
      <form className="form jform" onSubmit={submit}>
        <div className="ticket">
          <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => read(e.target.files?.[0])} />
          <button type="button" className="btn btn-quiet" onClick={() => picker.current?.click()} disabled={reading || !canRead}>
            <Icon name="camera" size={16} /> {reading ? 'Reading the page' : 'Read a written page'}
          </button>
          <p className="ticket-help">
            {canRead
              ? 'Take or pick a photo of a page from your paper journal. The writing is read into the box below, for you to check and correct. The photo is sent to Google Gemini to be read.'
              : 'Reading a handwritten page uses the planning assistant. Add its Gemini key in Settings first; typing an entry works without it.'}
          </p>
          {note && <p className="ticket-note" role="status">{note}</p>}
        </div>

        <div className="row">
          <label className="field field-date">
            <span>Day</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <label className="field">
            <span>Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Optional" maxLength={80} />
          </label>
        </div>

        <div className={pagePic ? 'jform-compare' : ''}>
          <label className="field">
            <span>What happened</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={pagePic ? 12 : 9} placeholder="Write as much as you like. A blank line starts a new paragraph; long entries run on to more pages." />
          </label>
          {pagePic && (
            <figure className="jform-page">
              <img src={pagePic} alt="The photo of the written page" />
              <label className="check">
                <input type="checkbox" checked={keepPage} onChange={(e) => setKeepPage(e.target.checked)} /> Keep this photo with the entry
              </label>
            </figure>
          )}
        </div>

        <fieldset className="jform-photos">
          <legend>Photos on the page{picked.length ? ` (${picked.length} of 4)` : ''}</legend>
          {photos.length > 0 ? (
            <ul>
              {photos.map((x) => {
                const on = picked.includes(x.id)
                return (
                  <li key={x.id}>
                    <button type="button" aria-pressed={on} disabled={!on && picked.length >= 4} onClick={() => setPicked(on ? picked.filter((id) => id !== x.id) : [...picked, x.id])} aria-label={`${on ? 'Remove' : 'Add'} photo${x.caption ? `: ${x.caption}` : ''}`}>
                      <img src={x.thumb_url || x.url} alt="" loading="lazy" />
                      {on && (
                        <span>
                          <Icon name="check" size={14} />
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="muted">This trip has no photos yet. Add some here and they join the trip’s photos too.</p>
          )}
          <Uploader target={{ moment_id: moment.id }} label="Add photos to the trip" imagesOnly compact />
        </fieldset>

        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="form-foot">
          {entry && (
            <button type="button" className="btn btn-quiet btn-left" onClick={remove} disabled={saving}>
              Remove entry
            </button>
          )}
          <button type="button" className="btn btn-quiet" onClick={() => onClose()}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={saving || reading}>
            {entry ? 'Save entry' : 'Add to the journal'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}

/* ───────── The page ───────── */

export function JournalPage({ id }: { id?: string }) {
  const { moments, media, settings, journal, ai, refreshShared } = useStore()
  // Entries are not part of the live sync, so look for the other person's new ones on opening the journal.
  useEffect(() => {
    refreshShared()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const today = todayStr()
  // A journal is for what has happened: trips that have started, newest first.
  const books = useMemo(() => moments.filter((m) => m.start_date <= today).sort((a, b) => b.start_date.localeCompare(a.start_date)), [moments, today])
  const counts = useMemo(() => {
    const n = new Map<string, number>()
    for (const e of journal) n.set(e.moment_id, (n.get(e.moment_id) ?? 0) + 1)
    return n
  }, [journal])
  const moment = books.find((m) => m.id === id) ?? books.find((m) => counts.has(m.id)) ?? books[0]
  const [form, setForm] = useState<{ entry?: JournalEntry; scan?: boolean } | null>(null)
  const [jump, setJump] = useState<{ page: number; n: number } | null>(null)

  // The pages are measured with the site's own fonts, so they are laid out again once those have loaded.
  const [fontsReady, setFontsReady] = useState(() => document.fonts?.status === 'loaded')
  useEffect(() => {
    let on = true
    document.fonts?.ready.then(() => on && setFontsReady(true))
    return () => void (on = false)
  }, [])
  const pages = useMemo(() => (moment ? buildBook(moment, journal, media, settings, tripPicture(moment, media), fontsReady) : []), [moment, journal, media, settings, fontsReady])
  const entries = useMemo(() => (moment ? journal.filter((e) => e.moment_id === moment.id).sort((a, b) => a.date.localeCompare(b.date) || a.updated_at.localeCompare(b.updated_at)) : []), [journal, moment])
  // The first page of each entry, in the same order the book lays them out.
  const entryPages = useMemo(() => pages.flatMap((p, i) => (p.kind === 'entry' && p.first ? [i] : [])), [pages])
  const open = (i: number) => entryPages[i] !== undefined && setJump({ page: entryPages[i], n: Date.now() })
  // After saving, open the book at the entry just written.
  const [justSaved, setJustSaved] = useState('')
  useEffect(() => {
    const i = entries.findIndex((e) => e.id === justSaved)
    if (i < 0 || entryPages[i] === undefined) return
    setJump({ page: entryPages[i], n: Date.now() })
    setJustSaved('')
  }, [justSaved, entries, entryPages])

  if (!moment) {
    return (
      <div className="page journalpage">
        <header className="page-head">
          <div>
            <h1>Journal</h1>
            <p className="lede">A book for every trip, written from what happened and from what you add.</p>
          </div>
        </header>
        <div className="empty">
          <p>The journal starts with your first trip. Once a trip has begun, its book appears here.</p>
          <Link to="moments" className="btn">
            Go to trips
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="page journalpage">
      <header className="page-head">
        <div>
          <h1>Journal</h1>
          <p className="lede">A book for every trip: the trip’s own story first, then what you write or copy in from paper.</p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn" onClick={() => setForm({})}>
            <Icon name="pencil" size={16} /> Write an entry
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => setForm({ scan: true })}>
            <Icon name="camera" size={16} /> Scan a written page
          </button>
        </div>
      </header>

      <Book key={moment.id} pages={pages} jump={jump} />

      <div className="jbelow">
      <section className="jentries" aria-label="Entries in this journal">
        <h2>
          {entries.length ? `${plural(entries.length, 'entry', 'entries')} in “${moment.title}”` : `Nothing written in “${moment.title}” yet`}
        </h2>
        {entries.length === 0 && <p className="muted">The book already holds the trip’s story, cities and photos. Add your own words with “Write an entry”, or photograph a page of your paper journal with “Scan a written page”.</p>}
        <ul>
          {entries.map((e, i) => (
            <li key={e.id}>
              <button type="button" className="jentries-open" onClick={() => open(i)}>
                <strong>{e.title || 'Untitled'}</strong>
                <span>
                  {longDate(e.date)}
                  {e.scanned ? ', from a written page' : ''}
                  {e.photo_ids.length ? `, ${plural(e.photo_ids.length, 'photo')}` : ''}
                </span>
              </button>
              <button type="button" className="icon-btn" onClick={() => setForm({ entry: e })} aria-label={`Edit entry: ${e.title || longDate(e.date)}`}>
                <Icon name="pencil" size={18} />
              </button>
            </li>
          ))}
        </ul>
        {ai.shared === 'no-table' && <p className="muted jentries-note">Entries are kept in this browser only for now. Run the “shared settings” step in DEPLOY.md once and they are shared between the two of you.</p>}
      </section>
      <section className="jshelf-wrap">
        <h2>All journals</h2>
        <nav className="jshelf" aria-label="Journals, one per trip">
        {books.map((m) => (
          <button key={m.id} type="button" className={m.id === moment.id ? 'is-current' : ''} aria-current={m.id === moment.id} onClick={() => go(`journal/${m.id}`)}>
            <img src={tripPicture(m, media)} alt="" loading="lazy" />
            <span className="jshelf-title">{m.title}</span>
            <span className="jshelf-meta">
              {fmtRange(m.start_date, m.end_date)}
              {counts.get(m.id) ? `, ${plural(counts.get(m.id)!, 'entry', 'entries')}` : ''}
            </span>
          </button>
        ))}
        </nav>

      </section>
      </div>

      {form && (
        <EntryForm
          moment={moment}
          entry={form.entry}
          startWithScan={form.scan}
          onClose={(saved) => {
            setForm(null)
            if (saved) setJustSaved(saved.id)
          }}
        />
      )}
    </div>
  )
}
