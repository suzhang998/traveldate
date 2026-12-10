import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { geoCentroid, geoMercator, geoPath } from 'd3-geo'
import type { Feature } from 'geojson'
import type { CountryFeature } from '../lib/geo'
import { normCountry } from '../lib/geo'
import { coarse, findCountry, loadDetail, mainland } from '../lib/detail'

export type Project = (point: [number, number]) => [number, number] | null

export interface MapContext {
  project: Project
  w: number
  h: number
  /** Metres per pixel at the centre of the view. */
  scale: number
}

interface Props {
  /** A country to highlight, and (unless `fit` says otherwise) to show in full. */
  country?: string
  /** 'country' fits the whole country in view; 'points' fits only the points and lets the country run off the edges. */
  fit?: 'country' | 'points'
  /** Points ([lng, lat]) that must be in view. With a country, the view covers both. */
  points?: [number, number][]
  /** Never zoom in closer than this many kilometres across. */
  minSpanKm?: number
  /** Share of the box kept clear around what is framed (0 to 0.4). */
  margin?: number
  className?: string
  label: string
  /** Drawn inside the map's SVG, above the land. */
  children?: (ctx: MapContext) => ReactNode
  /** Drawn as HTML on top of the map (buttons, photo bubbles). */
  overlay?: (ctx: MapContext) => ReactNode
}

const KM_PER_DEG = 111.32

/** A small still map of one country or one neighbourhood. Callers draw routes, pins and bubbles on top. */
export function MiniMap({ country, fit = 'country', points, minSpanKm = 0, margin = 0.14, className = '', label, children, overlay }: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 400, h: 300 })
  const [land, setLand] = useState<CountryFeature[]>(coarse)

  useEffect(() => {
    let live = true
    loadDetail().then((f) => live && setLand(f)).catch(() => {})
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: Math.max(120, el.clientWidth), h: Math.max(100, el.clientHeight) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const { w, h } = size
  const pointsKey = (points ?? []).map((p) => p.map((n) => n.toFixed(3)).join(',')).join(';')

  const projection = useMemo(() => {
    const pts = points ?? []
    const features: Feature[] = []
    const home = country ? findCountry(land, country) : null
    if (home && (fit === 'country' || !pts.length)) features.push(mainland(home, pts[0] ?? null) as Feature)
    let ring = pts
    if (pts.length && minSpanKm > 0) {
      // Pad a tight cluster so a single pin is not shown at street level.
      const c = geoCentroid({ type: 'MultiPoint', coordinates: pts })
      const dLat = minSpanKm / 2 / KM_PER_DEG
      const dLng = dLat / Math.max(0.2, Math.cos((c[1] * Math.PI) / 180))
      ring = [...pts, [c[0] - dLng, c[1]], [c[0] + dLng, c[1]], [c[0], c[1] - dLat], [c[0], c[1] + dLat]]
    }
    if (ring.length) features.push({ type: 'Feature', properties: {}, geometry: { type: 'MultiPoint', coordinates: ring } })
    const frame = { type: 'FeatureCollection' as const, features: features.length ? features : [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Point' as const, coordinates: [0, 20] } }] }
    const centre = geoCentroid(frame)
    const mx = Math.max(w * margin, 12)
    const my = Math.max(h * margin, 12)
    const p = geoMercator().rotate([-centre[0], 0])
    p.fitExtent([[mx, my], [w - mx, h - my]], frame)
    if (!isFinite(p.scale())) p.scale(150).translate([w / 2, h / 2])
    return p.clipExtent([[-2, -2], [w + 2, h + 2]]).precision(0.3)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country, fit, pointsKey, minSpanKm, margin, w, h, land])

  const path = useMemo(() => geoPath(projection), [projection])
  const homeKey = country ? normCountry(country) : ''
  const shapes = useMemo(
    () => land.map((f, i) => ({ key: i, d: path(f as any) ?? '', home: normCountry(f.properties.name) === homeKey })).filter((s) => s.d),
    [land, path, homeKey],
  )

  const ctx: MapContext = useMemo(() => {
    const mid = projection.invert?.([w / 2, h / 2]) ?? [0, 0]
    const right = projection.invert?.([w / 2 + 1, h / 2]) ?? [0, 0]
    const metres = Math.abs(right[0] - mid[0]) * KM_PER_DEG * 1000 * Math.cos((mid[1] * Math.PI) / 180)
    return { project: (pt) => projection(pt), w, h, scale: metres || 1 }
  }, [projection, w, h])

  return (
    <div className={`minimap ${className}`} ref={wrap}>
      <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label={label}>
        <rect className="mm-sea" width={w} height={h} />
        {shapes.map((s) => (
          <path key={s.key} d={s.d} className={s.home ? 'mm-land is-home' : 'mm-land'} />
        ))}
        {children?.(ctx)}
      </svg>
      {overlay && <div className="mm-overlay">{overlay(ctx)}</div>}
    </div>
  )
}
