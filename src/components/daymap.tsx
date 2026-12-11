import { Suspense, lazy, useMemo, useState } from 'react'
import { MiniMap, type MapContext } from './MiniMap'
import { useLoop } from './trip'
import { Icon } from './ui'

const StreetMap = lazy(() => import('./StreetMap'))

export interface DayPin {
  id: string
  label: string // a number for a planned stop, a letter for a special find
  name: string
  note: string
  color: string
  lat: number
  lng: number
}

const clamp01 = (t: number) => Math.max(0, Math.min(1, t))

/**
 * The day on a map. The planned stops are round, numbered pins joined in order, and a dot walks
 * the route over and over, lighting each stop as it gets there. Special finds are square,
 * lettered pins. On the live site it is a real street map; in the chat preview, or when the map
 * service is out of reach, it is a sketch with the same animation.
 */
export function DayMap({ centre, stops, finds, hot, onHot, place }: { centre: [number, number]; stops: DayPin[]; finds: DayPin[]; hot: string | null; onHot: (id: string | null) => void; place: string }) {
  const [street, setStreet] = useState(import.meta.env.MODE !== 'singlefile')
  const [note, setNote] = useState('')
  const [nonce, setNonce] = useState(0)
  const progress = useLoop(900 + Math.max(1, stops.length - 1) * 1100, 2600, nonce)
  const pins = useMemo(() => [...stops.map((s) => ({ ...s })), ...finds.map((f) => ({ ...f, shape: 'square' as const }))], [stops, finds])
  const route = useMemo(() => stops.map((s): [number, number] => [s.lng, s.lat]), [stops])
  const ids = useMemo(() => stops.map((s) => s.id), [stops])
  const points = useMemo<[number, number][]>(() => [centre, ...pins.map((p): [number, number] => [p.lng, p.lat])], [centre, pins])

  const swap = (
    <button type="button" className="mapcard-switch" onClick={() => { setNote(''); setStreet((v) => !v) }} aria-pressed={street}>
      <Icon name={street ? 'pencil' : 'globe'} size={13} /> {street ? 'Sketch map' : 'Street map'}
    </button>
  )
  const legend = (
    <p className="daymap-legend">
      {stops.length > 0 && (
        <span>
          <i className="is-stop" /> Your plan, in order
        </span>
      )}
      {finds.length > 0 && (
        <span>
          <i className="is-find" /> Special today
        </span>
      )}
    </p>
  )

  if (street) {
    return (
      <div className="mapcard mapcard-places mapcard-street daymap">
        <Suspense fallback={<p className="mapcard-empty">Loading the street map</p>}>
          <StreetMap
            centre={centre}
            pins={pins}
            route={route}
            routeIds={ids}
            hot={hot}
            onHot={onHot}
            onFail={() => {
              setStreet(false)
              setNote('The street map can’t be reached right now.')
            }}
          />
        </Suspense>
        {swap}
        {legend}
      </div>
    )
  }

  return (
    <div className="mapcard mapcard-places daymap">
      {swap}
      {note && <p className="mapcard-note" role="status">{note}</p>}
      <MiniMap country={undefined} points={points} minSpanKm={1.5} margin={0.2} label={`Today in ${place}`}>
        {({ project, scale, w, h }: MapContext) => {
          const mid = project(centre)
          const reach = Math.min(w, h) * 0.46
          const rings = [0.25, 0.5, 1, 2, 5, 10].filter((km) => (km * 1000) / scale <= reach && (km * 1000) / scale >= 40).slice(-2)
          const xy = stops.map((s) => project([s.lng, s.lat]))
          const line = xy.filter(Boolean) as [number, number][]
          const d = line.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')
          // The walker: equal time on each leg, like the street map's.
          const legs = Math.max(1, line.length - 1)
          const along = clamp01(progress) * legs
          const leg = Math.min(legs - 1, Math.floor(along))
          const f = along - leg
          const walker = line.length > 1 ? [line[leg][0] + (line[leg + 1][0] - line[leg][0]) * f, line[leg][1] + (line[leg + 1][1] - line[leg][1]) * f] : null
          return (
            <>
              {mid &&
                rings.map((km) => (
                  <g key={km}>
                    <circle className="mm-ring" cx={mid[0]} cy={mid[1]} r={(km * 1000) / scale} />
                    <text className="mm-ring-label" x={mid[0]} y={mid[1] - (km * 1000) / scale - 3} textAnchor="middle">
                      {km < 1 ? `${km * 1000} m` : `${km} km`}
                    </text>
                  </g>
                ))}
              {mid && (
                <g transform={`translate(${mid[0]},${mid[1]})`}>
                  <rect className="mm-centre" x={-4} y={-4} width={8} height={8} />
                  <text className="mm-label mm-label-small" y={17} textAnchor="middle">
                    {place} centre
                  </text>
                </g>
              )}
              {line.length > 1 && <path className="mm-walk daymap-ghost" d={d} />}
              {line.length > 1 && <path className="mm-walk" d={d} pathLength={1} style={{ strokeDashoffset: 1 - clamp01(progress) }} />}
              {finds.map((p) => {
                const at = project([p.lng, p.lat])
                if (!at) return null
                const active = hot === p.id
                return (
                  <g key={p.id} className={`mm-find c-${p.color} ${active ? 'is-hot' : ''}`} transform={`translate(${at[0]},${at[1]})`} onPointerEnter={() => onHot(p.id)} onPointerLeave={() => onHot(null)} onClick={() => onHot(active ? null : p.id)}>
                    <rect x={active ? -14 : -11} y={active ? -14 : -11} width={active ? 28 : 22} height={active ? 28 : 22} rx={6} />
                    <text y={4} textAnchor="middle">
                      {p.label}
                    </text>
                    {active && (
                      <text className="mm-label" y={-21} textAnchor="middle">
                        {p.name}
                      </text>
                    )}
                  </g>
                )
              })}
              {stops.map((p, i) => {
                const at = xy[i]
                if (!at) return null
                const reached = stops.length < 2 || along >= i - 0.02
                const active = hot === p.id
                return (
                  <g key={p.id} className={`mm-pin c-${p.color} is-in ${reached ? '' : 'is-ahead'} ${active ? 'is-hot' : ''}`} transform={`translate(${at[0]},${at[1]})`} onPointerEnter={() => onHot(p.id)} onPointerLeave={() => onHot(null)} onClick={() => onHot(active ? null : p.id)}>
                    <g className="mm-pin-body">
                      <circle r={active ? 14 : 11} />
                      <text y={4} textAnchor="middle">
                        {p.label}
                      </text>
                    </g>
                    {active && (
                      <text className="mm-label" y={-20} textAnchor="middle">
                        {p.name}
                      </text>
                    )}
                  </g>
                )
              })}
              {walker && progress < 1 && <circle className="daymap-walker" cx={walker[0]} cy={walker[1]} r={6} />}
            </>
          )
        }}
      </MiniMap>
      {pins.length === 0 && <p className="mapcard-empty">Places with a spot on the map show up here.</p>}
      {legend}
      {stops.length > 1 && (
        <button type="button" className="mapcard-hint" onClick={() => setNonce((n) => n + 1)}>
          <Icon name="replay" size={13} /> Replay
        </button>
      )}
    </div>
  )
}
