import { useRef, useState, type DragEvent } from 'react'
import type { UploadTarget } from '../lib/types'
import { useStore, type UploadProgress } from '../lib/store'
import { plural } from '../lib/util'

/** A drop area and a button for adding photos and videos to a moment or a chapter. */
export function Uploader({ target, label = 'Add photos and videos', hint, imagesOnly, compact }: { target: UploadTarget; label?: string; hint?: string; imagesOnly?: boolean; compact?: boolean }) {
  const { upload, say } = useStore()
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [progress, setProgress] = useState<UploadProgress | null>(null)
  const [errors, setErrors] = useState<string[]>([])

  const send = async (list: FileList | null) => {
    const files = Array.from(list ?? [])
    if (!files.length || progress) return
    setErrors([])
    const { added, errors: errs } = await upload(files, target, setProgress)
    setProgress(null)
    setErrors(errs)
    if (added.length) say(`${plural(added.length, 'file')} added`)
    if (input.current) input.current.value = ''
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    send(e.dataTransfer.files)
  }

  return (
    <div
      className={`uploader ${over ? 'is-over' : ''} ${compact ? 'is-compact' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      <input ref={input} type="file" multiple hidden accept={imagesOnly ? 'image/*' : 'image/*,video/*'} onChange={(e) => send(e.target.files)} />
      {progress ? (
        <div className="uploader-progress" role="status">
          <span>
            Adding {Math.min(progress.done + 1, progress.total)} of {progress.total}
          </span>
          <span className="bar">
            <span style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
          </span>
        </div>
      ) : (
        <>
          <button type="button" className="btn btn-quiet" onClick={() => input.current?.click()}>
            {label}
          </button>
          {!compact && <span className="muted">{hint ?? 'or drop them here'}</span>}
        </>
      )}
      {errors.length > 0 && (
        <ul className="form-error" role="alert">
          {errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
