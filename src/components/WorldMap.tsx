import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { geoCentroid, geoDistance, geoEqualEarth, geoGraticule10, geoInterpolate, geoOrthographic, geoPath, type GeoProjection } from 'd3-geo'
import type { Moment } from '../lib/types'
import type { Leg } from '../lib/journeys'
import { countries, normCountry } from '../lib/geo'
import { countryColors } from '../lib/colors'
import { isUpcoming } from '../lib/stats'
import { todayStr } from '../lib/util'
import { Icon, Segmented } from './ui'

interface Props {
  moments: Moment[] // in date order
  selectedId: string | null
  onSelect: (id: string | null) => void
  picking?: boolean
  onPick?: (lng: number, lat: number) => void
  draft?: [number, number] | null
  home?: [number, number] | null
  /** A small, still map for the dashboard: flat, no controls, no dragging. */
  compact?: boolean
  /** Flights to animate: planes fly each leg as `progress` goes from 0 to 1. */
  journey?: { legs: Leg[]; progress: number } | null
  /** Frame these points instead of the whole world (flat, still). Used by the trip card. */
  focus?: [number, number][] | null
  /** Turn the globe to face this point whenever it changes. */
  lookAt?: [number, number] | null
  /** Names for the labels on animated legs. */
  names?: { a: string; b: string }
}

/** A plane seen from above, nose pointing right. */
const PLANE = 'M11 0c0 1.1-1.6 1.9-3.3 1.9H3.8L-2.6 9.5h-2.7l3-7.6h-4.5l-2 2.6h-2.1l1.3-4.5-1.3-4.5h2.1l2 2.6h4.5l-3-7.6h2.7l6.4 7.6h3.9C9.4-1.9 11-1.1 11 0z'
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2)

type View = 'globe' | 'flat'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function WorldMap({ moments, selectedId, onSelect, picking, onPick, draft, home, compact, journey, focus, lookAt, names }: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 800, h: 600 })
  const [view, setView] = useState<View>(compact || focus ? 'flat' : 'globe')
  const [rot, setRot] = useState<[number, number]>(() => {
    // Start on the most recent place you have actually been.
    const last = [...moments].reverse().find((m) => !isUpcoming(m)) ?? moments[moments.length - 1]
    return last ? [-last.lng, clamp(-last.lat, -60, 60)] : [-10, -20]
  })
  const [k, setK] = useState(1)
  const [pan, setPan] = useState<[number, number]>([0, 0])
  const [hover, setHover] = useState<string | null>(null)
  const anim = useRef(0)

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: Math.max(200, el.clientWidth), h: Math.max(120, el.clientHeight) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const { w, h } = size
  const radius = Math.min(w, h) / 2 - 18

  const projection: GeoProjection = useMemo(() => {
    if (view === 'globe') {
      return geoOrthographic().translate([w / 2, h / 2]).scale(radius * k).rotate([rot[0], rot[1]]).clipAngle(90).precision(0.4)
    }
    const pad = compact ? 4 : 14
    if (focus && focus.length) {
      // Centre on the journey so it never straddles the edge of the map, then zoom to fit it.
      const points = { type: 'MultiPoint' as const, coordinates: focus }
      const c = geoCentroid(points)
      const world = geoEqualEarth().fitExtent([[0, 0], [w, h]], { type: 'Sphere' }).scale()
      const p = geoEqualEarth().rotate([-c[0], 0])
      const mx = Math.max(w * 0.16, 78) // room for the "from" labels at either end
      p.fitExtent([[mx, h * 0.24], [w - mx, h * 0.76]], points)
      const max = world * 6
      if (isFinite(p.scale()) && p.scale() <= max) return p
      // A very short hop (or a single point) would zoom in absurdly far: cap the zoom and keep it centred.
      const box = isFinite(p.scale()) ? geoPath(p).bounds(points) : null
      const centre = (box && p.invert?.([(box[0][0] + box[1][0]) / 2, (box[0][1] + box[1][1]) / 2])) || c
      const mid = p.scale(max).translate([0, 0])(centre) ?? [0, 0]
      return p.translate([w / 2 - mid[0], h / 2 - mid[1]])
    }
    const p = geoEqualEarth().rotate([-11, 0]).fitExtent([[pad, pad], [w - pad, h - pad]], { type: 'Sphere' })
    return p.scale(p.scale() * k).translate([w / 2 + pan[0], h / 2 + pan[1]])
  }, [view, w, h, radius, k, rot, pan, compact, focus])

  const path = useMemo(() => geoPath(projection), [projection])

  // Each visited country gets its own color; countries only on the calendar get stripes.
  const colors = useMemo(() => countryColors(moments), [moments])
  const soon = useMemo(() => {
    const today = todayStr()
    return new Set(moments.filter((m) => m.country && isUpcoming(m, today)).map((m) => normCountry(m.country)))
  }, [moments])

  const land = useMemo(
    () =>
      countries.map((f, i) => {
        const key = normCountry(f.properties.name)
        const color = colors.get(key)
        return { key: i, d: path(f as any) ?? '', cls: color ? `wm-land is-visited c-${color}` : soon.has(key) ? 'wm-land is-soon' : 'wm-land' }
      }),
    [path, colors, soon],
  )
  const sphere = useMemo(() => path({ type: 'Sphere' }) ?? '', [path])
  const graticule = useMemo(() => path(geoGraticule10()) ?? '', [path])

  // Flight legs when any are logged (each pair of airports once); otherwise the order you travelled in.
  const route = useMemo(() => {
    const today = todayStr()
    const out: { d: string; soon: boolean }[] = []
    const seen = new Set<string>()
    for (const m of moments) {
      for (const f of m.flights) {
        if (f.from_lat == null || f.from_lng == null || f.to_lat == null || f.to_lng == null) continue
        const key = [f.from, f.to].sort().join('-')
        if (seen.has(key)) continue
        seen.add(key)
        const d = path({ type: 'LineString', coordinates: [[f.from_lng, f.from_lat], [f.to_lng, f.to_lat]] })
        if (d) out.push({ d, soon: isUpcoming(m, today) })
      }
    }
    if (seen.size) return out
    const past = moments.filter((m) => !isUpcoming(m, today))
    for (let i = 1; i < past.length; i++) {
      const a = past[i - 1]
      const b = past[i]
      if (a.lng === b.lng && a.lat === b.lat) continue
      const d = path({ type: 'LineString', coordinates: [[a.lng, a.lat], [b.lng, b.lat]] })
      if (d) out.push({ d, soon: false })
    }
    return out
  }, [moments, path])

  const visible = useCallback(
    (lng: number, lat: number) => view === 'flat' || geoDistance([lng, lat], [-rot[0], -rot[1]]) < Math.PI / 2 - 0.03,
    [view, rot],
  )

  // Turn the globe to face a moment when it is selected.
  const flyTo = useCallback(
    (lng: number, lat: number) => {
      cancelAnimationFrame(anim.current)
      const from: [number, number] = [-rot[0], -rot[1]]
      const to: [number, number] = [lng, clamp(lat, -70, 70)]
      const interp = geoInterpolate(from, to)
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      const dur = reduce ? 0 : 900
      const t0 = performance.now()
      const step = (now: number) => {
        const t = dur ? clamp((now - t0) / dur, 0, 1) : 1
        const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
        const c = interp(e)
        setRot([-c[0], -c[1]])
        if (t < 1) anim.current = requestAnimationFrame(step)
      }
      anim.current = requestAnimationFrame(step)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rot],
  )

  const lastFlown = useRef<string | null>(null)
  useEffect(() => {
    if (!selectedId || selectedId === lastFlown.current) {
      lastFlown.current = selectedId
      return
    }
    lastFlown.current = selectedId
    const m = moments.find((x) => x.id === selectedId)
    if (m && view === 'globe') flyTo(m.lng, m.lat)
  }, [selectedId, moments, view, flyTo])

  const lookKey = lookAt ? lookAt.join(',') : ''
  useEffect(() => {
    if (lookAt && view === 'globe') flyTo(lookAt[0], lookAt[1])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookKey, view])

  useEffect(() => () => cancelAnimationFrame(anim.current), [])

  // Drag to turn (globe) or pan (flat); pinch or wheel to zoom.
  const pointers = useRef(new Map<number, [number, number]>())
  const moved = useRef(0)
  const pinch = useRef(0)

  const onPointerDown = (e: RPointerEvent) => {
    if (compact) return
    cancelAnimationFrame(anim.current)
    pointers.current.set(e.pointerId, [e.clientX, e.clientY])
    moved.current = 0
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = Math.hypot(a[0] - b[0], a[1] - b[1])
    }
  }

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const prev = pointers.current.get(e.pointerId)
      if (!prev) return
      const dx = e.clientX - prev[0]
      const dy = e.clientY - prev[1]
      pointers.current.set(e.pointerId, [e.clientX, e.clientY])
      if (pointers.current.size === 2) {
        const [a, b] = [...pointers.current.values()]
        const dist = Math.hypot(a[0] - b[0], a[1] - b[1])
        if (pinch.current) setK((v) => clamp(v * (dist / pinch.current), 1, 8))
        pinch.current = dist
        moved.current += 10
        return
      }
      moved.current += Math.abs(dx) + Math.abs(dy)
      if (view === 'globe') {
        const deg = 180 / Math.PI / (radius * k)
        setRot(([l, p]) => [l + dx * deg, clamp(p - dy * deg, -80, 80)])
      } else {
        setPan(([x, y]) => [x + dx, y + dy])
      }
    }
    const up = (e: PointerEvent) => {
      pointers.current.delete(e.pointerId)
      pinch.current = 0
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [view, radius, k])

  useEffect(() => {
    const el = wrap.current
    if (!el || compact) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      setK((v) => clamp(v * Math.exp(-e.deltaY * 0.0015), 1, 8))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [compact])

  const onClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (compact || moved.current > 6) return
    if (picking && onPick) {
      const box = e.currentTarget.getBoundingClientRect()
      const pt = projection.invert?.([e.clientX - box.left, e.clientY - box.top])
      if (pt && isFinite(pt[0]) && isFinite(pt[1]) && Math.abs(pt[1]) <= 90) {
        if (view === 'globe' && Math.hypot(e.clientX - box.left - w / 2, e.clientY - box.top - h / 2) > radius * k) return
        onPick(((pt[0] + 540) % 360) - 180, pt[1])
      }
      return
    }
    onSelect(null)
  }

  const resetView = (v: View) => {
    setView(v)
    setK(1)
    setPan([0, 0])
  }

  const pins = moments
    .map((m) => ({ m, xy: projection([m.lng, m.lat]), show: visible(m.lng, m.lat) }))
    .filter((p) => p.xy && p.show)
    // draw the selected pin last so it sits on top
    .sort((a, b) => Number(a.m.id === selectedId) - Number(b.m.id === selectedId))

  // Animated legs: a faint full route, a trail that grows, and a plane at its tip.
  const flying = (journey?.legs ?? []).map((leg, i) => {
    const span = leg.slot[1] - leg.slot[0]
    const local = clamp((journey!.progress - leg.slot[0]) / span, 0, 1)
    const t = easeInOut(local)
    const at = geoInterpolate(leg.from, leg.to)
    const pos = at(t)
    const ahead = projection(at(Math.min(1, t + 0.01)))
    const behind = projection(at(Math.max(0, t - 0.01)))
    const xy = projection(pos)
    const angle = ahead && behind ? (Math.atan2(ahead[1] - behind[1], ahead[0] - behind[0]) * 180) / Math.PI : 0
    const firstOfWho = leg.slot[0] === 0
    return {
      key: i,
      who: leg.who,
      ghost: path({ type: 'LineString', coordinates: [leg.from, leg.to] }) ?? '',
      trail: t > 0.002 ? path({ type: 'LineString', coordinates: [leg.from, pos] }) ?? '' : '',
      plane: local > 0 && local < 1 && xy && visible(pos[0], pos[1]) ? { xy, angle } : null,
      start: firstOfWho && visible(leg.from[0], leg.from[1]) ? projection(leg.from) : null,
      startLabel: `${leg.who === 'a' ? names?.a ?? '' : leg.who === 'b' ? names?.b ?? '' : 'Together'} from ${leg.fromCity}`.trim(),
      end: leg.slot[1] === 1 && visible(leg.to[0], leg.to[1]) ? projection(leg.to) : null,
      endLabel: leg.toCity,
      landed: local >= 1,
    }
  })
  // One label per origin and one for where everyone lands, even when two people share an airport.
  const startLabels = new Map<string, { xy: [number, number]; text: string }>()
  for (const f of flying) {
    if (!f.start) continue
    const key = f.start.map((n) => Math.round(n)).join(',')
    const had = startLabels.get(key)
    startLabels.set(key, { xy: f.start, text: had ? `${had.text.replace(/ from .*/, '')} and ${f.startLabel}` : f.startLabel })
  }
  const landing = flying.find((f) => f.end)

  const draftXY = draft && visible(draft[0], draft[1]) ? projection(draft) : null
  const homeXY = home && visible(home[0], home[1]) ? projection(home) : null

  return (
    <div className={`worldmap ${picking ? 'is-picking' : ''} ${compact ? 'is-compact' : ''} is-${view}`} ref={wrap}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        width={w}
        height={h}
        onPointerDown={onPointerDown}
        onClick={onClick}
        role="img"
        aria-label={`World map with ${moments.length} places marked`}
      >
        <defs>
          <radialGradient id="wm-sea" cx="36%" cy="30%" r="78%">
            <stop offset="0" stopColor="#5fb0ff" />
            <stop offset="1" stopColor="#1f6fe0" />
          </radialGradient>
          <pattern id="wm-stripes" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="7" height="7" fill="#fff" />
            <rect width="3.5" height="7" fill="#ffc83d" />
          </pattern>
        </defs>
        {view === 'globe' && <ellipse className="wm-shadow" cx={w / 2} cy={h / 2 + radius * k + 10} rx={radius * k * 0.72} ry={10} />}
        <path className="wm-sphere" d={sphere} fill={view === 'globe' ? 'url(#wm-sea)' : undefined} />
        <path className="wm-graticule" d={graticule} />
        <g>
          {land.map((c) => (c.d ? <path key={c.key} d={c.d} className={c.cls} /> : null))}
        </g>
        <g className={`wm-route ${journey ? 'is-dimmed' : ''}`}>
          {route.map((r, i) => (
            <path key={i} d={r.d} className={r.soon ? 'is-soon' : ''} />
          ))}
        </g>
        {homeXY && (
          <g transform={`translate(${homeXY[0]},${homeXY[1]})`} className="wm-home">
            <path d="M-6 1 0-5l6 6v6h-12z" />
          </g>
        )}
        {pins.map(({ m, xy }) => {
          const active = m.id === selectedId
          const labelled = !compact && (active || hover === m.id)
          const upcoming = isUpcoming(m)
          const r = compact ? 3.6 : 6
          return (
            <g
              key={m.id}
              transform={`translate(${xy![0]},${xy![1]})`}
              className={`wm-pin ${m.kind} ${active ? 'is-active' : ''} ${upcoming ? 'is-soon' : ''}`}
              onClick={(e) => {
                e.stopPropagation()
                if (moved.current <= 6) onSelect(m.id)
              }}
              onPointerEnter={() => setHover(m.id)}
              onPointerLeave={() => setHover(null)}
              tabIndex={compact ? -1 : 0}
              role={compact ? undefined : 'button'}
              aria-label={compact ? undefined : `${m.title}, ${m.place}${upcoming ? ', upcoming' : ''}`}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(m.id)}
            >
              <circle className="wm-hit" r={16} />
              {active && !compact && <circle className="wm-ring" r={14} />}
              {m.kind === 'celebration' && !compact ? <path className="wm-dot" d="M0-9 2.5-2.5 9 0 2.5 2.5 0 9-2.5 2.5-9 0-2.5-2.5z" /> : <circle className="wm-dot" r={r} />}
              {labelled && (
                <text className="wm-label" y={-16} textAnchor="middle">
                  {m.place}
                </text>
              )}
            </g>
          )
        })}
        {journey && (
          <g className="wm-journey">
            {flying.map((f) => (
              <path key={`g${f.key}`} className="wm-leg-ghost" d={f.ghost} />
            ))}
            {flying.map((f) => (f.trail ? <path key={`c${f.key}`} className="wm-leg-case" d={f.trail} /> : null))}
            {flying.map((f) => (f.trail ? <path key={`t${f.key}`} className={`wm-leg who-${f.who}`} d={f.trail} /> : null))}
            {[...startLabels.values()].map((l, i) => (
              <g key={`s${i}`} transform={`translate(${l.xy[0]},${l.xy[1]})`}>
                <circle className="wm-origin" r={5} />
                <text className="wm-label" y={22} textAnchor="middle">
                  {l.text}
                </text>
              </g>
            ))}
            {landing?.end && (
              <g transform={`translate(${landing.end[0]},${landing.end[1]})`}>
                {flying.every((f) => f.landed) && <circle className="wm-ring" r={14} />}
                <text className="wm-label wm-label-big" y={-18} textAnchor="middle">
                  {landing.endLabel}
                </text>
              </g>
            )}
            {flying.map((f) =>
              f.plane ? (
                <g key={`p${f.key}`} transform={`translate(${f.plane.xy[0]},${f.plane.xy[1]}) rotate(${f.plane.angle})`}>
                  <path className={`wm-plane who-${f.who}`} d={PLANE} />
                </g>
              ) : null,
            )}
          </g>
        )}
        {draftXY && (
          <g transform={`translate(${draftXY[0]},${draftXY[1]})`} className="wm-draft">
            <circle r={9} />
            <circle r={2.5} />
          </g>
        )}
      </svg>

      {!compact && <div className="wm-controls">
        <Segmented<View> label="Map style" value={view} onChange={resetView} options={[{ value: 'globe', label: 'Globe' }, { value: 'flat', label: 'Flat' }]} />
        <div className="wm-zoom">
          <button type="button" className="icon-btn" onClick={() => setK((v) => clamp(v * 1.5, 1, 8))} aria-label="Zoom in">
            <Icon name="plus" size={18} />
          </button>
          <button type="button" className="icon-btn" onClick={() => setK((v) => clamp(v / 1.5, 1, 8))} aria-label="Zoom out">
            <Icon name="minus" size={18} />
          </button>
        </div>
      </div>}
    </div>
  )
}
