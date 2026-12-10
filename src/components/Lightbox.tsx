import { useEffect, useState } from 'react'
import type { Media, Moment } from '../lib/types'
import { useStore } from '../lib/store'
import { filmStamp, fmtDate } from '../lib/util'
import { Icon } from './ui'

interface Props {
  items: Media[]
  index: number
  onIndex: (i: number) => void
  onClose: () => void
  moment?: Moment
}

export function Lightbox({ items, index, onIndex, onClose, moment }: Props) {
  const { updateMedia, deleteMedia, saveMoment, say } = useStore()
  const item = items[index]
  const [caption, setCaption] = useState(item?.caption ?? '')
  const [date, setDate] = useState(item?.taken_on ?? '')
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    setCaption(item?.caption ?? '')
    setDate(item?.taken_on ?? '')
    setConfirming(false)
  }, [item?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.tagName === 'INPUT'
      if (e.key === 'Escape') onClose()
      if (typing) return
      if (e.key === 'ArrowRight' && index < items.length - 1) onIndex(index + 1)
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [index, items.length, onIndex, onClose])

  if (!item) return null

  const saveCaption = async () => {
    if (caption === item.caption && (date || null) === item.taken_on) return
    try {
      await updateMedia(item.id, { caption: caption.trim(), taken_on: date || null })
      say('Saved')
    } catch (e) {
      say(e instanceof Error ? e.message : 'Could not save')
    }
  }

  const remove = async () => {
    try {
      await deleteMedia(item)
      say('Deleted')
      if (items.length <= 1) onClose()
      else onIndex(Math.min(index, items.length - 2))
    } catch (e) {
      say(e instanceof Error ? e.message : 'Could not delete')
    }
  }

  const makeCover = async () => {
    if (!moment) return
    await saveMoment({ ...moment, cover_id: item.id })
    say('Cover changed')
  }

  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label="Photo viewer">
      <button type="button" className="icon-btn lb-close" onClick={onClose} aria-label="Close">
        <Icon name="close" />
      </button>
      <div className="lb-stage" onClick={(e) => e.target === e.currentTarget && onClose()}>
        {index > 0 && (
          <button type="button" className="icon-btn lb-nav lb-prev" onClick={() => onIndex(index - 1)} aria-label="Previous">
            <Icon name="left" />
          </button>
        )}
        <div className="lb-frame" key={item.id}>
          {item.kind === 'video' ? <video src={item.url} controls autoPlay playsInline poster={item.thumb_url || undefined} /> : <img src={item.url} alt={item.caption} />}
          {item.kind === 'photo' && item.taken_on && <span className="stamp">{filmStamp(item.taken_on)}</span>}
        </div>
        {index < items.length - 1 && (
          <button type="button" className="icon-btn lb-nav lb-next" onClick={() => onIndex(index + 1)} aria-label="Next">
            <Icon name="right" />
          </button>
        )}
      </div>
      <div className="lb-bar">
        <input className="lb-caption" value={caption} onChange={(e) => setCaption(e.target.value)} onBlur={saveCaption} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} placeholder="Add a short description" aria-label="Caption" maxLength={140} />
        <label className="lb-date">
          <span className="sr-only">Date taken</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} onBlur={saveCaption} title={date ? fmtDate(date) : 'Date taken'} />
        </label>
        <span className="lb-count">
          {index + 1} of {items.length}
        </span>
        {moment && moment.cover_id !== item.id && (
          <button type="button" className="btn btn-ghost-light" onClick={makeCover}>
            Use as cover
          </button>
        )}
        {confirming ? (
          <>
            <button type="button" className="btn btn-danger" onClick={remove}>
              Delete for good
            </button>
            <button type="button" className="btn btn-ghost-light" onClick={() => setConfirming(false)}>
              Keep
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-ghost-light" onClick={() => setConfirming(true)}>
            Delete
          </button>
        )}
      </div>
    </div>
  )
}
