import { useEffect, useRef } from 'react'
import { LngLatBounds, Map as GLMap, Marker, NavigationControl, Popup, type GeoJSONSource } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { MAP_STYLE } from '../lib/services'

/**
 * A real, zoomable street map (MapLibre drawing OpenStreetMap data). The tiles come from
 * OpenFreeMap, which is free and needs no key. To use another provider (MapTiler, Stadia...),
 * put its style address, key included, in VITE_MAP_STYLE.
 * This file is loaded only when someone opens a street map, so it costs nothing until then.
 */

export interface StreetPin {
  id: string
  label: string // the number shown on the pin
  name: string
  note: string
  color: string
  lng: number
  lat: number
  /** 'square' marks a pin that is not one of the numbered stops (a special find, say). */
  shape?: 'square'
}

interface Props {
  centre: [number, number]
  pins: StreetPin[]
  /**
   * The day's stops in order, as [lng, lat]. When given, a line is drawn through them and a dot
   * travels along it, over and over; the pins whose ids are in `routeIds` light up as it arrives.
   */
  route?: [number, number][]
  routeIds?: string[]
  hot: string | null
  onHot(id: string | null): void
  onFail(): void
}

export default function StreetMap({ centre, pins, route, routeIds, hot, onHot, onFail }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const made = useRef(new Map<string, HTMLElement>())
  const handlers = useRef({ onHot, onFail })
  handlers.current = { onHot, onFail }
  const signature = pins.map((p) => `${p.id}:${p.lng},${p.lat}:${p.label}:${p.name}`).join('|') + '#' + (route ?? []).map((p) => p.join(',')).join('|')

  useEffect(() => {
    if (!box.current) return
    let map: GLMap
    let ready = false
    let gone = false
    const fail = () => {
      if (!ready && !gone) handlers.current.onFail()
    }
    const timer = window.setTimeout(fail, 9000)
    try {
      map = new GLMap({ container: box.current, style: MAP_STYLE, center: centre, zoom: 12, attributionControl: { compact: true }, cooperativeGestures: true })
    } catch {
      window.clearTimeout(timer)
      handlers.current.onFail()
      return
    }
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    let raf = 0
    map.on('load', () => {
      ready = true
      window.clearTimeout(timer)
      const stops = route ?? []
      if (stops.length < 2) return
      const line = (coords: [number, number][]) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: coords } })
      map.addSource('day-route', { type: 'geojson', data: line(stops) })
      map.addLayer({ id: 'day-route', type: 'line', source: 'day-route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1d1a4d', 'line-width': 3.5, 'line-dasharray': [0.2, 1.8] } })
      const lit = (upTo: number) => (routeIds ?? []).forEach((id, i) => made.current.get(id)?.classList.toggle('is-ahead', i > upTo))
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
      // A dot walks the day: one leg every 1.1 seconds, a pause at the end, then again.
      const dot = document.createElement('span')
      dot.className = 'sm-walker'
      const walker = new Marker({ element: dot }).setLngLat(stops[0]).addTo(map)
      const legs = stops.length - 1
      const run = legs * 1100
      let start = performance.now() + 700
      const tick = (now: number) => {
        if (gone) return
        let t = now - start
        if (t > run + 2600) {
          start = now + 500
          t = -500
        }
        const along = Math.max(0, Math.min(1, t / run)) * legs
        const leg = Math.min(legs - 1, Math.floor(along))
        const f = along - leg
        const a = stops[leg]
        const b = stops[leg + 1]
        const at: [number, number] = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
        walker.setLngLat(at)
        ;(map.getSource('day-route') as GeoJSONSource | undefined)?.setData(line([...stops.slice(0, leg + 1), at]))
        lit(t < 0 ? -1 : along >= legs ? legs : leg)
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    })
    // Before the style has arrived, an error means the map service itself is out of reach.
    map.on('error', () => fail())

    const elements = made.current
    elements.clear()
    const bounds = new LngLatBounds(centre, centre)
    for (const p of pins) {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = `sm-pin c-${p.color}${p.shape === 'square' ? ' is-square' : ''}`
      el.textContent = p.label
      el.setAttribute('aria-label', p.name)
      el.addEventListener('pointerenter', () => handlers.current.onHot(p.id))
      el.addEventListener('pointerleave', () => handlers.current.onHot(null))

      const card = document.createElement('div')
      card.className = 'sm-card'
      const title = document.createElement('strong')
      title.textContent = p.name
      card.append(title)
      if (p.note) {
        const note = document.createElement('p')
        note.textContent = p.note
        card.append(note)
      }
      const link = document.createElement('a')
      link.href = `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`
      link.target = '_blank'
      link.rel = 'noreferrer'
      link.textContent = 'Open in Google Maps'
      card.append(link)

      new Marker({ element: el }).setLngLat([p.lng, p.lat]).setPopup(new Popup({ offset: 20, closeButton: false, maxWidth: '240px' }).setDOMContent(card)).addTo(map)
      elements.set(p.id, el)
      bounds.extend([p.lng, p.lat])
    }
    if (pins.length) map.fitBounds(bounds, { padding: 56, maxZoom: 15, duration: 0 })

    return () => {
      gone = true
      cancelAnimationFrame(raf)
      window.clearTimeout(timer)
      elements.clear()
      map.remove()
    }
    // The map is rebuilt only when the pins themselves change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, centre[0], centre[1]])

  useEffect(() => {
    for (const [id, el] of made.current) el.classList.toggle('is-hot', id === hot)
  }, [hot, signature])

  // MapLibre sets its own positioning on the element it draws into, so that element sits inside a sized wrapper.
  return (
    <div className="streetmap">
      <div className="streetmap-canvas" ref={box} />
    </div>
  )
}
