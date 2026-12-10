import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { Chapter, Msg, Platform } from '../lib/types'
import { useStore } from '../lib/store'
import { parseInstagram, parsePasted } from '../lib/chatImport'
import { fmtDate, nowIso, uid } from '../lib/util'
import { Lightbox } from '../components/Lightbox'
import { Uploader } from '../components/Uploader'
import { Icon, Modal, Photo } from '../components/ui'

const PLATFORMS: { value: Platform; label: string }[] = [
  { value: 'dating', label: 'Dating app' },
  { value: 'instagram', label: 'Instagram or Messenger' },
  { value: 'imessage', label: 'iMessage or SMS' },
  { value: 'other', label: 'Somewhere else' },
]

const ORDINALS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']

export function HowWeMet() {
  const { chapters, settings } = useStore()
  const [form, setForm] = useState<Chapter | 'new' | null>(null)

  return (
    <div className="page met">
      <header className="page-head">
        <div>
          <h1>How we met</h1>
          <p className="lede">
            The first messages between {settings.name_a} and {settings.name_b}, kept in the order they happened.
          </p>
        </div>
        <button type="button" className="btn" onClick={() => setForm('new')}>
          Add a chapter
        </button>
      </header>

      {chapters.length === 0 && (
        <div className="empty">
          <p>No chapters yet. Start with the very first message: paste the conversation, or add screenshots.</p>
        </div>
      )}

      {chapters.map((c, i) => (
        <ChapterView key={c.id} chapter={c} index={i} onEdit={() => setForm(c)} />
      ))}

      {form && <ChapterForm chapter={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </div>
  )
}

function ChapterView({ chapter, index, onEdit }: { chapter: Chapter; index: number; onEdit: () => void }) {
  const { media, settings, deleteChapter, say } = useStore()
  const shots = useMemo(() => media.filter((x) => x.chapter_id === chapter.id), [media, chapter.id])
  const [shown, setShown] = useState(chapter.messages.length)
  const [open, setOpen] = useState<number | null>(null)
  const [confirming, setConfirming] = useState(false)
  const timer = useRef(0)
  const playing = shown < chapter.messages.length

  useEffect(() => {
    setShown(chapter.messages.length)
    return () => window.clearInterval(timer.current)
  }, [chapter.messages.length])

  const replay = () => {
    window.clearInterval(timer.current)
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    setShown(0)
    timer.current = window.setInterval(() => {
      setShown((n) => {
        if (n + 1 >= chapter.messages.length) window.clearInterval(timer.current)
        return n + 1
      })
    }, 1100)
  }

  const remove = async () => {
    try {
      await deleteChapter(chapter.id)
      say('Chapter deleted')
    } catch (e) {
      say(e instanceof Error ? e.message : 'Could not delete')
    }
  }

  const name = (from: Msg['from']) => (from === 'a' ? settings.name_a : settings.name_b)
  const platform = PLATFORMS.find((p) => p.value === chapter.platform)?.label ?? ''

  return (
    <section className="chapter">
      <div className="chapter-intro">
        <p className="chapter-no">Chapter {ORDINALS[index] ?? index + 1}</p>
        <h2>{chapter.title}</h2>
        <p className="muted">
          {platform}
          {chapter.happened_on ? `, ${fmtDate(chapter.happened_on)}` : ''}
        </p>
        {chapter.note && <p className="chapter-note">{chapter.note}</p>}
        <div className="chapter-actions">
          {chapter.messages.length > 1 && (
            <button type="button" className="btn btn-quiet" onClick={replay} disabled={playing}>
              <Icon name="replay" size={16} /> {playing ? 'Replaying' : 'Replay it'}
            </button>
          )}
          <button type="button" className="btn btn-quiet" onClick={onEdit}>
            Edit
          </button>
          {confirming ? (
            <>
              <button type="button" className="btn btn-danger" onClick={remove}>
                Delete chapter
              </button>
              <button type="button" className="btn btn-quiet" onClick={() => setConfirming(false)}>
                Keep it
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-quiet" onClick={() => setConfirming(true)}>
              Delete
            </button>
          )}
        </div>
      </div>

      <div className="chapter-body">
        {chapter.messages.length > 0 && (
          <div className={`thread thread-${chapter.platform}`} aria-live="polite">
            {chapter.messages.slice(0, shown).map((m, i) => {
              const first = i === 0 || chapter.messages[i - 1].from !== m.from
              return (
                <div key={i} className={`msg msg-${m.from} ${first ? 'is-first' : ''}`}>
                  {first && <span className="msg-name">{name(m.from)}</span>}
                  <p className="bubble">{m.text}</p>
                </div>
              )
            })}
            {playing && (
              <div className={`msg msg-${chapter.messages[shown].from} is-first`}>
                <span className="msg-name">{name(chapter.messages[shown].from)}</span>
                <p className="bubble typing" aria-label="typing">
                  <i />
                  <i />
                  <i />
                </p>
              </div>
            )}
          </div>
        )}

        <div className="shots">
          {shots.map((x, i) => (
            <Photo key={x.id} media={x} print stamp={false} onClick={() => setOpen(i)} label="Open screenshot" />
          ))}
          <Uploader target={{ chapter_id: chapter.id }} label="Add screenshots" imagesOnly compact />
        </div>
      </div>

      {open != null && shots[open] && <Lightbox items={shots} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </section>
  )
}

function ChapterForm({ chapter, onClose }: { chapter?: Chapter; onClose: () => void }) {
  const { settings, chapters, saveChapter, say } = useStore()
  const serialize = (list: Msg[]) => list.map((m) => `${m.from === 'a' ? settings.name_a : settings.name_b}: ${m.text}`).join('\n')
  const [title, setTitle] = useState(chapter?.title ?? '')
  const [platform, setPlatform] = useState<Platform>(chapter?.platform ?? 'dating')
  const [date, setDate] = useState(chapter?.happened_on ?? '')
  const [note, setNote] = useState(chapter?.note ?? '')
  const [text, setText] = useState(chapter ? serialize(chapter.messages) : '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  const preview = useMemo(() => parsePasted(text, settings.name_a, settings.name_b), [text, settings.name_a, settings.name_b])

  const importFile = async (f: File | undefined) => {
    if (!f) return
    setError('')
    try {
      const msgs = parseInstagram(await f.text(), settings.name_a, settings.name_b)
      setText(serialize(msgs))
      if (!date && msgs[0]?.at) setDate(msgs[0].at.slice(0, 10))
      setPlatform('instagram')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read that file.')
    }
    if (file.current) file.current.value = ''
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return setError('Give this chapter a title.')
    setSaving(true)
    const c: Chapter = {
      id: chapter?.id ?? uid(),
      title: title.trim(),
      platform,
      happened_on: date || null,
      note: note.trim(),
      messages: preview,
      position: chapter?.position ?? (chapters.length ? Math.max(...chapters.map((x) => x.position)) + 1 : 0),
      created_at: chapter?.created_at ?? nowIso(),
    }
    try {
      await saveChapter(c)
      say(chapter ? 'Chapter saved' : 'Chapter added')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Try again.')
      setSaving(false)
    }
  }

  return (
    <Modal title={chapter ? 'Edit chapter' : 'Add a chapter'} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <div className="row">
          <label className="field">
            <span>Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="The match" maxLength={80} />
          </label>
          <label className="field">
            <span>Where it happened</span>
            <select value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>
              {PLATFORMS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="row">
          <label className="field">
            <span>Date (optional)</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field">
            <span>A note about it (optional)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Three days before we actually met" maxLength={200} />
          </label>
        </div>

        <label className="field">
          <span>The conversation</span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={9}
            placeholder={`${settings.name_a}: hey, is that your dog?\n${settings.name_b}: it is now`}
          />
        </label>
        <p className="field-help">
          One message per line, starting with a name and a colon. {preview.length ? `${preview.length} message${preview.length === 1 ? '' : 's'} recognised.` : ''} Screenshots can be added to the chapter after you save it.
        </p>
        <div>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => importFile(e.target.files?.[0])} />
          <button type="button" className="btn btn-quiet" onClick={() => file.current?.click()}>
            Import an Instagram export file
          </button>
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}

        <footer className="form-foot">
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={saving}>
            {saving ? 'Saving' : chapter ? 'Save chapter' : 'Add chapter'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
