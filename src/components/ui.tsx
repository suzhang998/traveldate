import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import type { Media } from '../lib/types'
import { go, href } from '../lib/router'
import { filmStamp } from '../lib/util'

export function Link({ to, className, children, label }: { to: string; className?: string; children: ReactNode; label?: string }) {
  const onClick = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return
    e.preventDefault()
    go(to)
  }
  return (
    <a href={href(to)} onClick={onClick} className={className} aria-label={label}>
      {children}
    </a>
  )
}

const ICONS: Record<string, ReactNode> = {
  home: <path d="M4 11.5 12 5l8 6.5V20h-5v-5H9v5H4z" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17" />
    </>
  ),
  frames: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="1.5" />
      <path d="m4 16 4.5-4.5 4 4 2.5-2.5L20 17" />
      <circle cx="15.5" cy="9.5" r="1.3" />
    </>
  ),
  chat: <path d="M5 6h14v10h-7l-4 3.5V16H5z" />,
  play: <path d="M8 5.5v13l10.5-6.5z" />,
  pause: <path d="M8 5.5v13M16 5.5v13" />,
  gear: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3M6 6l2.1 2.1M15.9 15.9 18 18M18 6l-2.1 2.1M8.1 15.9 6 18" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  book: <path d="M12 6.5c-2-1.300-4.500-1.500-7.500-1v12.500c3-.500 5.500-.300 7.500 1 2-1.300 4.500-1.500 7.500-1V5.500c-3-.500-5.500-.300-7.500 1zM12 6.5V19" />,
  camera: (
    <>
      <path d="M4 8.500h3.200l1.300-2h7l1.300 2H20v10H4z" />
      <circle cx="12" cy="13.300" r="3" />
    </>
  ),
  minus: <path d="M5 12h14" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  left: <path d="M14.5 5.5 8 12l6.5 6.5" />,
  right: <path d="M9.5 5.5 16 12l-6.5 6.5" />,
  sound: <path d="M4 10v4h3.5L12 18V6L7.5 10zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />,
  mute: <path d="M4 10v4h3.5L12 18V6L7.5 10zM16 9.5l4 5M20 9.5l-4 5" />,
  replay: <path d="M5 12a7 7 0 1 0 2.2-5.1M5 4.5v3.5h3.5" />,
  plane: <path d="M3.5 13.5 21 5.5l-5 14-3.2-6.2zM12.8 13.3 21 5.5" />,
  bed: <path d="M3.5 18.5v-12M3.5 15h17v3.500M20.5 15v-2.500a3 3 0 0 0-3-3H10v5.500M6.8 12.200a1.4 1.4 0 1 0 0-.010" />,
  check: <path d="m5.5 12.5 4.2 4.200L18.5 7.5" />,
  calendar: (
    <>
      <rect x="4" y="5.5" width="16" height="14.5" rx="2" />
      <path d="M4 10h16M8.5 3.500v4M15.5 3.500v4" />
    </>
  ),
  heart: <path d="M12 19.500s-7-4.3-7-9.300A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.200c0 5-7 9.3-7 9.300z" />,
  pencil: <path d="m5 19 .800-3.600L15.6 5.600l2.8 2.8-9.8 9.800zM13.8 7.400l2.8 2.8" />,
  trash: <path d="M5.5 7.500h13M9.5 7.500v-2h5v2M7.5 7.500l.800 11.500h7.400l.800-11.5" />,
  ticket: <path d="M4 7.5h16v3a2 2 0 0 0 0 3.500v3H4v-3a2 2 0 0 0 0-3.500zM14.500 7.500v9" />,
  cake: <path d="M5 19.500h14v-6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2zM5 15.500c2.300 1.600 4.700-1.600 7 0s4.700-1.600 7 0M12 11.500v-3M12 6.200a1 1 0 1 0 0-.010" />,
  star: <path d="m12 4.500 2.300 4.800 5.200.700-3.800 3.600.900 5.200-4.600-2.500-4.600 2.500.900-5.200-3.800-3.600 5.200-.700z" />,
  train: <path d="M7 4.500h10a2 2 0 0 1 2 2v8.500a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6.500a2 2 0 0 1 2-2zM5 11.500h14M8.500 14.300v.010M15.500 14.300v.010M8 17l-2 3M16 17l2 3" />,
  bus: <path d="M5.500 5.500h13a1.500 1.500 0 0 1 1.500 1.500v9.500H4V7a1.500 1.500 0 0 1 1.500-1.500zM4 11.500h16M7 16.500v2M17 16.500v2M7.500 14v.010M16.500 14v.010" />,
  car: <path d="M5 16.500v-4l1.800-4.500h10.400l1.800 4.500v4zM5 12.500h14M7 16.500v1.500M17 16.500v1.500M7.800 14.500v.010M16.200 14.500v.010" />,
  ferry: <path d="M4 14.500h16l-2 4H6zM7 14.500v-4h10v4M10 10.500v-3h4v3M3.500 20.500c1.400-.900 2.800-.900 4.200 0s2.800.900 4.300 0 2.800-.900 4.200 0 2.800.900 4.300 0" />,
  shirt: <path d="M8.500 4.500 4 7.200l1.800 3.300 1.700-.900v9.900h9v-9.900l1.700.900L20 7.200l-4.500-2.700a3.500 3.500 0 0 1-7 0z" />,
  umbrella: <path d="M12 3.500v1.200M4 12.500a8 8 0 0 1 16 0zM12 12.500v6a2 2 0 0 1-4 0" />,
  bag: <path d="M6 8.500h12a1.500 1.500 0 0 1 1.500 1.500v8.500A1.500 1.500 0 0 1 18 20H6a1.500 1.500 0 0 1-1.500-1.500V10A1.500 1.500 0 0 1 6 8.500zM9 8.500v-2.500a1.500 1.500 0 0 1 1.500-1.500h3A1.500 1.500 0 0 1 15 6v2.500M9 12v4.500M15 12v4.500" />,
  food: <path d="M6.500 4v6.500a2 2 0 0 0 4 0V4M8.500 4v16M16.500 4c-1.700 1-2.500 3-2.500 5.500s.800 3.500 2.500 3.500V4zM16.500 13v7" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.500V12l3 2" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="3.800" />
      <path d="M12 3.500v2M12 18.500v2M3.500 12h2M18.500 12h2M6 6l1.400 1.400M16.600 16.600 18 18M18 6l-1.400 1.400M7.400 16.600 6 18" />
    </>
  ),
  wind: <path d="M3.500 9h9.500a2.500 2.500 0 1 0-2.500-2.500M3.500 13h14a2.500 2.500 0 1 1-2.500 2.500M3.500 17h6" />,
  snow: <path d="M12 3.500v17M4.600 7.800l14.800 8.400M19.400 7.800 4.600 16.200M9.500 4.800 12 7l2.500-2.200M9.500 19.200 12 17l2.500 2.200" />,
  pin: (
    <>
      <path d="M12 20.5s6-5.6 6-10.3a6 6 0 0 0-12 0c0 4.7 6 10.3 6 10.300z" />
      <circle cx="12" cy="10" r="2" />
    </>
  ),
}

export function Icon({ name, size = 20 }: { name: keyof typeof ICONS | string; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  )
}

interface PhotoProps {
  media: Media
  print?: boolean
  stamp?: boolean
  full?: boolean
  className?: string
  onClick?: () => void
  label?: string
}

/** A picture with the film-camera date stamp. `print` adds the paper border of a lab print. */
export function Photo({ media, print, stamp = true, full, className = '', onClick, label }: PhotoProps) {
  const src = full ? media.url : media.thumb_url || media.url
  const inner = (
    <>
      {media.kind === 'video' && !media.thumb_url ? (
        <video src={media.url} muted playsInline preload="metadata" />
      ) : (
        <img src={src} alt={media.caption || ''} loading="lazy" width={media.width} height={media.height} />
      )}
      {media.kind === 'video' && (
        <span className="photo-play">
          <Icon name="play" size={18} />
        </span>
      )}
      {stamp && media.taken_on && <span className="stamp">{filmStamp(media.taken_on)}</span>}
    </>
  )
  const cls = `photo ${print ? 'photo-print' : ''} ${className}`
  return onClick ? (
    <button type="button" className={cls} onClick={onClick} aria-label={label ?? (media.caption || 'Open photo')}>
      {inner}
    </button>
  ) : (
    <span className={cls}>{inner}</span>
  )
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const first = ref.current?.querySelector<HTMLElement>('input, textarea, select, button.btn')
    first?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
