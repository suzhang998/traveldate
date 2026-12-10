import { useEffect, useRef } from 'react'
import { LngLatBounds, Map as GLMap, Marker, NavigationControl, Popup } from 'maplibre-gl'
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
}

interface Props {
  centre: [number, number]
  pins: StreetPin[]
  hot: string | null
  onHot(id: string | null): void
  onFail(): void
}

export default function StreetMap({ centre, pins, hot, onHot, onFail }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const made = useRef(new Map<string, HTMLElement>())
  const handlers = useRef({ onHot, onFail })
  handlers.current = { onHot, onFail }
  const signature = pins.map((p) => `${p.id}:${p.lng},${p.lat}:${p.label}:${p.name}`).join('|')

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
    map.on('load', () => {
      ready = true
      window.clearTimeout(timer)
    })
    // Before the style has arrived, an error means the map service itself is out of reach.
    map.on('error', () => fail())

    const elements = made.current
    elements.clear()
    const bounds = new LngLatBounds(centre, centre)
    for (const p of pins) {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = `sm-pin c-${p.color}`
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
