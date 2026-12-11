import type { AllData, Chapter, CityStop, Flight, Media, Mode, Moment, SpotKind, Stay, Transport, Who } from './types'
import { addDays, hashStr, mulberry32, todayStr } from './util'

/**
 * Sample content for demo mode. Nothing here is real: the "photos" are small
 * generated landscapes and every trip, flight and hotel is made up, so the site
 * has something to show before you add your own.
 */

// sky top, sky bottom, sun, three ridges
const PALETTES = [
  ['#ff7aa8', '#ffd27a', '#fff3c4', '#ff4d8d', '#c22e7a', '#5b1a66'],
  ['#2d8cff', '#a6e3ff', '#fff7d6', '#19c29b', '#0e8f8a', '#145066'],
  ['#ff8b3d', '#ffd86b', '#fff8dc', '#f2552c', '#b83a2a', '#5e1f33'],
  ['#3b2a8c', '#ff6fa3', '#ffd27a', '#6b3fd4', '#3e2494', '#1d1a4d'],
  ['#7ee0b5', '#f4f7b0', '#fffbe0', '#19c29b', '#0b8a6a', '#0c4f4a'],
  ['#ffc83d', '#ffe9a8', '#fffdf0', '#ff8b3d', '#e0562f', '#7a2b3c'],
]

function ridge(rand: () => number, w: number, h: number, base: number, amp: number): string {
  const steps = 8
  const pts: [number, number][] = []
  for (let i = 0; i <= steps; i++) pts.push([(w / steps) * i, base + (rand() - 0.5) * amp])
  let d = `M0 ${h} L0 ${pts[0][1].toFixed(0)}`
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]
    const [x1, y1] = pts[i]
    const mx = (x0 + x1) / 2
    d += ` C${mx.toFixed(0)} ${y0.toFixed(0)} ${mx.toFixed(0)} ${y1.toFixed(0)} ${x1.toFixed(0)} ${y1.toFixed(0)}`
  }
  return d + ` L${w} ${h} Z`
}

export function scene(seed: string, w: number, h: number, paletteIndex?: number): string {
  const rand = mulberry32(hashStr(seed))
  const p = PALETTES[paletteIndex ?? Math.floor(rand() * PALETTES.length)]
  const sunX = w * (0.2 + rand() * 0.6)
  const sunY = h * (0.22 + rand() * 0.22)
  const sunR = Math.min(w, h) * (0.07 + rand() * 0.06)
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">` +
    `<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p[0]}"/><stop offset="0.7" stop-color="${p[1]}"/></linearGradient>` +
    `<radialGradient id="g"><stop offset="0" stop-color="${p[2]}" stop-opacity=".9"/><stop offset="1" stop-color="${p[2]}" stop-opacity="0"/></radialGradient></defs>` +
    `<rect width="${w}" height="${h}" fill="url(#s)"/>` +
    `<circle cx="${sunX.toFixed(0)}" cy="${sunY.toFixed(0)}" r="${(sunR * 3.2).toFixed(0)}" fill="url(#g)"/>` +
    `<circle cx="${sunX.toFixed(0)}" cy="${sunY.toFixed(0)}" r="${sunR.toFixed(0)}" fill="${p[2]}"/>` +
    `<path d="${ridge(rand, w, h, h * 0.58, h * 0.16)}" fill="${p[3]}" opacity=".9"/>` +
    `<path d="${ridge(rand, w, h, h * 0.7, h * 0.14)}" fill="${p[4]}"/>` +
    `<path d="${ridge(rand, w, h, h * 0.84, h * 0.1)}" fill="${p[5]}"/>` +
    `</svg>`
  return 'data:image/svg+xml,' + encodeURIComponent(svg)
}

const at = '2026-01-01T00:00:00.000Z'

// A few airports for the sample flights: code -> [city, lat, lng]
const AIRPORTS: Record<string, [string, number, number]> = {
  LHR: ['London', 51.47, -0.454],
  YYZ: ['Toronto', 43.677, -79.631],
  LIS: ['Lisbon', 38.77, -9.128],
  KIX: ['Osaka', 34.435, 135.244],
  NAP: ['Naples', 40.886, 14.291],
  JFK: ['New York', 40.642, -73.788],
  KEF: ['Reykjavík', 63.998, -22.624],
  CPT: ['Cape Town', -33.969, 18.596],
  CDG: ['Paris', 49.003, 2.567],
  MEX: ['Mexico City', 19.435, -99.073],
  HND: ['Tokyo', 35.549, 139.785],
}

function leg(id: string, who: Who, number: string, from: string, to: string, depart: string, arrive: string, seat = ''): Flight {
  const a = AIRPORTS[from]
  const b = AIRPORTS[to]
  return {
    id, who, airline: 'Sample Air', number, from, from_city: a[0], from_lat: a[1], from_lng: a[2], to, to_city: b[0], to_lat: b[1], to_lng: b[2],
    depart, arrive, seat, confirmation: 'SAMPLE',
  }
}

/** Out-and-back sample flights around a trip's dates, for one of you or for both together. */
function returnTrip(id: string, hub: string, dest: string, start: string, end: string, hours: number, who: Who = 'both'): Flight[] {
  const land = (date: string, depart: string) => {
    const [h, m] = depart.split(':').map(Number)
    const total = h * 60 + m + Math.round(hours * 60)
    const day = addDays(date, Math.floor(total / 1440))
    const p = (n: number) => String(n).padStart(2, '0')
    return `${day}T${p(Math.floor((total % 1440) / 60))}:${p(total % 60)}`
  }
  const n = 100 + (hashStr(id + who) % 800)
  const out = who === 'b' ? '08:15' : '09:40'
  return [
    leg(`${id}-${who}-f1`, who, `SA ${n}`, hub, dest, `${start}T${out}`, land(start, out), who === 'both' ? '23A, 23B' : '23A'),
    leg(`${id}-${who}-f2`, who, `SA ${n + 1}`, dest, hub, `${end}T17:15`, land(end, '17:15'), who === 'both' ? '31E, 31F' : '31E'),
  ]
}

/** Sample long-distance phase: one of you flies in from London, the other from Toronto. */
function meetUp(id: string, dest: string, start: string, end: string, hoursA: number, hoursB: number): Flight[] {
  return [...returnTrip(id, 'LHR', dest, start, end, hoursA, 'a'), ...returnTrip(id, 'YYZ', dest, start, end, hoursB, 'b')].sort((x, y) => x.depart.localeCompare(y.depart))
}

const stay = (id: string, name: string, city: string, check_in: string, check_out: string, note = 'Sample hotel'): Stay => ({ id, name, city, check_in, check_out, confirmation: 'SAMPLE', note })
type PlaceSeed = [name: string, kind: SpotKind, lat: number, lng: number, note: string]

function ride(id: string, mode: Mode, from: [string, number, number], depart: string, arrive: string, operator: string, number: string, note = ''): Transport {
  return { id, mode, from_name: from[0], from_lat: from[1], from_lng: from[2], depart, arrive, operator, number, seat: '', confirmation: 'SAMPLE', note }
}

function town(id: string, name: string, country: string, lat: number, lng: number, arrive: string, leave: string, note: string, done: boolean, places: PlaceSeed[], transports: Transport[] = []): CityStop {
  return {
    id, name, country, lat, lng, arrive, leave, note, transports,
    spots: places.map(([n, kind, la, ln, text], i) => ({ id: `${id}-s${i}`, name: n, kind, done, note: text, lat: la, lng: ln, photo_id: null, web_pic: true })),
  }
}

/** Marks places in a town as needing a booking that has not been made. */
const toBookAt = (c: CityStop, names: string[]): CityStop => ({ ...c, spots: c.spots.map((sp) => (names.includes(sp.name) ? { ...sp, book: 'needed' as const } : sp)) })

/** Files a town's places under days, in order: one date per place. */
const dated = (c: CityStop, days: string[]): CityStop => ({ ...c, spots: c.spots.map((sp, i) => ({ ...sp, day: days[i] ?? null, done: (days[i] ?? '') < todayStr() })) })

interface Seed {
  id: string
  title: string
  kind: Moment['kind']
  place: string
  country: string
  lat: number
  lng: number
  start: string
  end: string | null
  story: string
  palette: number
  shots: string[] // captions; '' for none
  flights?: Flight[]
  stays?: Stay[]
  cities: CityStop[]
}

function seeds(): Seed[] {
  const today = todayStr()
  const t0 = addDays(today, 23) // the sample Japan trip
  const day = (n: number) => addDays(t0, n)
  const p0 = addDays(today, 128) // the sample Patagonia trip
  return [
    {
      id: 'm-lisbon', title: 'Lisbon in the rain', kind: 'trip', place: 'Lisbon', country: 'Portugal', lat: 38.72, lng: -9.14,
      start: '2025-03-14', end: '2025-03-19', palette: 1,
      story: 'Sample entry. It rained four days out of five, so we learned every café on the hill and stopped minding.',
      shots: ['Tram 28, first morning', '', 'The viewpoint, between showers', '', 'Custard tarts, round three'],
      flights: meetUp('m-lisbon', 'LIS', '2025-03-14', '2025-03-19', 2.8, 7.2),
      stays: [stay('m-lisbon-h', 'Casa do Miradouro', 'Lisbon', '2025-03-14', '2025-03-19')],
      cities: [
        town('c-lisbon', 'Lisbon', 'Portugal', 38.722, -9.139, '2025-03-14', '2025-03-19', 'Sample notes. Seven hills, one very patient tram.', true, [
          ['Belém Tower', 'sight', 38.692, -9.216, 'Went for the tower, stayed for the pastry shop down the road.'],
          ['Tram 28', 'sight', 38.716, -9.136, 'Ride it end to end early, before the queue forms.'],
          ['Time Out Market', 'food', 38.707, -9.146, 'One of everything, shared at the long tables.'],
          ['LX Factory', 'culture', 38.703, -9.179, 'Bookshop in an old print works. Lost two hours.'],
        ], [ride('r-lisbon-1', 'metro', ['Lisbon Airport', 38.774, -9.134], '2025-03-14T13:10', '2025-03-14T13:45', 'Metro de Lisboa', 'Red line', 'Sample ride from the airport.')]),
      ],
    },
    {
      id: 'm-kyoto', title: 'Cherry blossom week', kind: 'trip', place: 'Kyoto', country: 'Japan', lat: 35.01, lng: 135.77,
      start: '2025-04-02', end: '2025-04-09', palette: 0,
      story: 'Sample entry. We timed it by luck. Petals on the canal, lanterns at dusk, and far too many photos of the same tree.',
      shots: ['The canal at six in the morning', '', '', 'Lanterns in Gion', '', 'Last evening', ''],
      flights: meetUp('m-kyoto', 'KIX', '2025-04-02', '2025-04-09', 13.5, 14.2),
      stays: [stay('m-kyoto-h1', 'Ryokan Hanami', 'Kyoto', '2025-04-02', '2025-04-07'), stay('m-kyoto-h2', 'Canal Side Inn', 'Osaka', '2025-04-07', '2025-04-09')],
      cities: [
        town('c-kyoto25', 'Kyoto', 'Japan', 35.011, 135.768, '2025-04-02', '2025-04-07', 'Sample notes. Temples before breakfast, blossom after.', true, [
          ['Fushimi Inari Shrine', 'sight', 34.967, 135.773, 'Ten thousand gates. We made it about halfway up.'],
          ['Arashiyama Bamboo Grove', 'nature', 35.017, 135.672, 'Quiet for exactly nine minutes at dawn.'],
          ['Nishiki Market', 'food', 35.005, 135.765, 'Lunch on sticks, one stall at a time.'],
          ['Kinkaku-ji', 'culture', 35.039, 135.729, 'The gold one. Yes, it really is that gold.'],
        ], [ride('r-kyoto25-1', 'train', ['Kansai Airport', 34.435, 135.244], '2025-04-03T00:10', '2025-04-03T01:28', 'JR West', 'Haruka 60', 'Sample ride from the airport.')]),
        town('c-osaka25', 'Osaka', 'Japan', 34.694, 135.502, '2025-04-07', '2025-04-09', 'Sample notes. Two days of eating.', true, [
          ['Dotonbori', 'night', 34.669, 135.501, 'Neon, takoyaki and a very large mechanical crab.'],
          ['Osaka Castle', 'sight', 34.687, 135.526, 'Blossom all the way round the moat.'],
        ], [ride('r-osaka25-1', 'train', ['Kyoto', 35.011, 135.768], '2025-04-07T10:30', '2025-04-07T10:59', 'JR West', 'Special Rapid', 'Sample ride. Half an hour, no booking needed.')]),
      ],
    },
    {
      id: 'm-amalfi', title: 'Birthday weekend by the sea', kind: 'celebration', place: 'Amalfi', country: 'Italy', lat: 40.63, lng: 14.6,
      start: '2025-07-11', end: '2025-07-13', palette: 2,
      story: 'Sample entry. A lemon cake, a borrowed boat and one candle that would not stay lit.',
      shots: ['The cake', '', 'From the boat', ''],
      flights: meetUp('m-amalfi', 'NAP', '2025-07-11', '2025-07-13', 2.7, 9),
      stays: [stay('m-amalfi-h', 'Villa Limone', 'Amalfi', '2025-07-11', '2025-07-13')],
      cities: [
        town('c-amalfi', 'Amalfi', 'Italy', 40.634, 14.603, '2025-07-11', '2025-07-13', 'Sample notes. Everything is uphill, including the way down.', true, [
          ['Path of the Gods', 'nature', 40.628, 14.53, 'The walk above the coast. Start early, bring water.'],
          ['Amalfi Cathedral', 'sight', 40.634, 14.603, 'Sixty-two steps and a striped front.'],
        ], [ride('r-amalfi-1', 'ferry', ['Naples', 40.838, 14.255], '2025-07-11T15:00', '2025-07-11T16:35', 'Sample Ferries', 'Fast boat', 'Sample ride along the coast.')]),
      ],
    },
    {
      id: 'm-paris1', title: 'A long weekend in Paris', kind: 'trip', place: 'Paris', country: 'France', lat: 48.86, lng: 2.35,
      start: '2025-09-12', end: '2025-09-15', palette: 3,
      story: 'Sample entry. Mostly walking, mostly bread.',
      shots: ['Sunday market', '', 'The river at dusk'],
      flights: meetUp('m-paris1', 'CDG', '2025-09-12', '2025-09-15', 1.3, 7.5),
      stays: [stay('m-paris1-h', 'Hôtel des Toits', 'Paris', '2025-09-12', '2025-09-15')],
      cities: [
        town('c-paris25', 'Paris', 'France', 48.857, 2.352, '2025-09-12', '2025-09-15', 'Sample notes. A city best seen at walking pace.', true, [
          ['Musée d’Orsay', 'culture', 48.86, 2.327, 'The clock window on the top floor.'],
          ['Canal Saint-Martin', 'sight', 48.872, 2.365, 'Picnic on the lock gates at sunset.'],
          ['Marché d’Aligre', 'food', 48.849, 2.378, 'Cheese for the train home.'],
        ]),
      ],
    },
    {
      id: 'm-nyc', title: "New Year's Eve", kind: 'celebration', place: 'New York', country: 'United States of America', lat: 40.71, lng: -74.0,
      start: '2025-12-31', end: null, palette: 3,
      story: 'Sample entry. We skipped the crowd and counted down from a rooftop in Brooklyn.',
      shots: ['Eleven fifty-eight', '', 'Midnight'],
      flights: meetUp('m-nyc', 'JFK', '2025-12-29', '2026-01-02', 8, 1.6),
      stays: [stay('m-nyc-h', 'The Brooklyn Loft', 'New York', '2025-12-29', '2026-01-02')],
      cities: [
        town('c-nyc', 'New York', 'United States of America', 40.713, -74.006, '2025-12-31', '2025-12-31', 'Sample notes. Cold, loud, perfect.', true, [
          ['Brooklyn Bridge', 'sight', 40.706, -73.997, 'Walked across at dusk on the last day of the year.'],
          ['A rooftop in Williamsburg', 'night', 40.714, -73.961, 'Where we counted down.'],
        ]),
      ],
    },
    {
      id: 'm-iceland', title: 'Chasing the northern lights', kind: 'trip', place: 'Reykjavík', country: 'Iceland', lat: 64.15, lng: -21.94,
      start: '2026-02-05', end: '2026-02-10', palette: 4,
      story: 'Sample entry. Three nights of cloud, then one sky we will be describing badly for years.',
      shots: ['The night it finally happened', '', 'Black sand, frozen fingers', '', '', 'Hot springs at sunrise'],
      flights: returnTrip('m-iceland', 'LHR', 'KEF', '2026-02-05', '2026-02-10', 3.2),
      stays: [stay('m-iceland-h', 'Harbour House', 'Reykjavík', '2026-02-05', '2026-02-08'), stay('m-iceland-h2', 'Black Beach Cabins', 'Vík', '2026-02-08', '2026-02-10')],
      cities: [
        town('c-rvk', 'Reykjavík', 'Iceland', 64.147, -21.94, '2026-02-05', '2026-02-08', 'Sample notes. Small, bright, expensive.', true, [
          ['Hallgrímskirkja', 'sight', 64.142, -21.927, 'Lift to the top for the coloured roofs.'],
          ['Blue Lagoon', 'nature', 63.88, -22.449, 'Booked for the evening we landed.'],
        ], [ride('r-rvk-1', 'bus', ['Keflavík Airport', 63.985, -22.605], '2026-02-05T13:30', '2026-02-05T14:15', 'Airport coach', 'Sample service', 'Sample ride from the airport.')]),
        town('c-vik', 'Vík', 'Iceland', 63.419, -19.006, '2026-02-08', '2026-02-10', 'Sample notes. Where the lights finally showed.', true, [
          ['Skógafoss', 'nature', 63.532, -19.511, 'Stopped on the drive. Soaked in seconds.'],
          ['Reynisfjara Beach', 'nature', 63.404, -19.045, 'Black sand and waves you do not turn your back on.'],
        ], [ride('r-vik-1', 'car', ['Reykjavík', 64.147, -21.94], '2026-02-08T09:00', '2026-02-08T11:40', 'Rental car', '', 'Sample drive along the south coast.')]),
      ],
    },
    {
      id: 'm-cape', title: 'The road down the coast', kind: 'trip', place: 'Cape Town', country: 'South Africa', lat: -33.92, lng: 18.42,
      start: '2026-05-20', end: '2026-05-30', palette: 5,
      story: 'Sample entry. Ten days, one small car, penguins on a beach and a mountain we climbed at the wrong time of day.',
      shots: ['Chapman’s Peak', '', 'Penguins, as promised', '', 'The top, eventually', '', '', ''],
      flights: returnTrip('m-cape', 'LHR', 'CPT', '2026-05-20', '2026-05-30', 11.6),
      stays: [stay('m-cape-h1', 'Sea Point Rooms', 'Cape Town', '2026-05-20', '2026-05-25'), stay('m-cape-h2', 'The Whale House', 'Hermanus', '2026-05-25', '2026-05-30')],
      cities: [
        town('c-cpt', 'Cape Town', 'South Africa', -33.925, 18.424, '2026-05-20', '2026-05-25', 'Sample notes. A mountain in the middle of a city.', true, [
          ['Table Mountain', 'nature', -33.963, 18.403, 'Up on foot, down by cable car.'],
          ['Boulders Beach', 'nature', -34.197, 18.451, 'Penguins, as promised.'],
          ['Chapman’s Peak Drive', 'sight', -34.088, 18.359, 'Every bend is the best view so far.'],
          ['Kirstenbosch Garden', 'nature', -33.988, 18.433, 'Picnic under the tree canopy walkway.'],
          ['Bo-Kaap', 'culture', -33.921, 18.415, 'The street of painted houses.'],
        ]),
        town('c-hermanus', 'Hermanus', 'South Africa', -34.419, 19.235, '2026-05-25', '2026-05-30', 'Sample notes. Whale watching from the cliff path.', true, [
          ['Hermanus Cliff Path', 'nature', -34.421, 19.244, 'Twelve kilometres along the bay.'],
        ], [ride('r-hermanus-1', 'car', ['Cape Town', -33.925, 18.424], '2026-05-25T10:00', '2026-05-25T11:50', 'Rental car', '', 'Sample drive over the pass.')]),
      ],
    },
    {
      id: 'm-paris', title: 'Anniversary dinner', kind: 'celebration', place: 'Paris', country: 'France', lat: 48.86, lng: 2.35,
      start: '2026-08-22', end: null, palette: 0,
      story: 'Sample entry. The same table as last year. We ordered the same thing on purpose.',
      shots: ['Our table', '', 'The walk back'],
      flights: returnTrip('m-paris', 'LHR', 'CDG', '2026-08-21', '2026-08-23', 1.3),
      stays: [stay('m-paris-h', 'Hôtel des Toits', 'Paris', '2026-08-21', '2026-08-23')],
      cities: [
        town('c-paris26', 'Paris', 'France', 48.857, 2.352, '2026-08-22', '2026-08-22', 'Sample notes. Back for one evening.', true, [
          ['The same corner table', 'food', 48.853, 2.369, 'Booked a year ahead, on the way out the door.'],
        ]),
      ],
    },
    {
      id: 'm-cdmx', title: 'Day of the Dead', kind: 'trip', place: 'Mexico City', country: 'Mexico', lat: 19.43, lng: -99.13,
      start: '2026-10-30', end: '2026-11-03', palette: 2,
      story: 'Sample entry. Marigolds everywhere, music until four, and a market we got happily lost in.',
      shots: ['Marigolds in the square', '', '', 'The parade', ''],
      flights: returnTrip('m-cdmx', 'LHR', 'MEX', '2026-10-30', '2026-11-03', 11.4),
      stays: [stay('m-cdmx-h', 'Casa Cempasúchil', 'Mexico City', '2026-10-30', '2026-11-03')],
      cities: [
        town('c-cdmx', 'Mexico City', 'Mexico', 19.433, -99.133, '2026-10-30', '2026-11-03', 'Sample notes. Bigger than we could cover, so we picked a corner.', true, [
          ['Zócalo', 'sight', 19.433, -99.133, 'The square, covered in marigolds.'],
          ['Frida Kahlo Museum', 'culture', 19.355, -99.163, 'The blue house. Book tickets ahead.'],
          ['Xochimilco', 'nature', 19.257, -99.103, 'Painted boats and floating mariachis.'],
          ['Mercado de Coyoacán', 'food', 19.352, -99.161, 'Tostadas at the counter in the middle.'],
        ]),
      ],
    },
    // Upcoming: dated from today so the countdowns and the planner always have something to plan.
    {
      // A trip that is always under way "today", so the day's plan and its map have something to show.
      id: 'm-now', title: 'Québec and Montréal by train', kind: 'trip', place: 'Québec', country: 'Canada', lat: 46.81, lng: -71.21,
      start: addDays(today, -1), end: addDays(today, 4), palette: 0,
      story: 'Sample trip, set to be happening right now. Snow on the ramparts, then two days in Montréal.',
      shots: ['From the boardwalk', ''],
      stays: [stay('m-now-h', 'Auberge du Vieux-Port', 'Québec', addDays(today, -1), addDays(today, 2))],
      cities: [
        dated(
          town('c-now', 'Québec', 'Canada', 46.813, -71.208, addDays(today, -1), addDays(today, 2), 'Sample notes. Small enough to walk, steep enough to earn dinner.', false, [
            ['Château Frontenac', 'sight', 46.812, -71.205, 'A look inside the lobby, then the view from the terrace.'],
            ['Terrasse Dufferin', 'sight', 46.8112, -71.2046, 'Morning walk along the boardwalk above the river.'],
            ['Quartier Petit-Champlain', 'sight', 46.8118, -71.2028, 'The old street of shops under the cliff. Take the stairs down.'],
            ['Marché du Vieux-Port', 'food', 46.8172, -71.2118, 'Lunch from the stalls.'],
            ['Musée de la civilisation', 'culture', 46.8153, -71.2022, 'An afternoon indoors if it snows.'],
            ['Montmorency Falls', 'nature', 46.8908, -71.1477, 'Higher than Niagara. Bus 800 from the centre.'],
            ['Plains of Abraham', 'nature', 46.8009, -71.219, 'Snowshoes can be rented at the park office.'],
          ], [ride('r-now-1', 'train', ['Montréal', 45.5, -73.567], `${addDays(today, -1)}T09:00`, `${addDays(today, -1)}T12:14`, 'VIA Rail', 'Train 22', 'Sample ride.')]),
          [addDays(today, -1), today, today, today, today, addDays(today, 1), addDays(today, 1)],
        ),
        dated(
          town('c-now2', 'Montréal', 'Canada', 45.508, -73.561, addDays(today, 2), addDays(today, 4), 'Sample notes. Bagels first, everything else after.', false, [
            ['Mont Royal', 'nature', 45.5048, -73.5878, 'Up to the lookout before lunch.'],
            ['Marché Jean-Talon', 'food', 45.5364, -73.6146, 'Sample find for a slow morning.'],
            ['Vieux-Montréal', 'sight', 45.5075, -73.5544, 'The old port after dark.'],
          ], [{ ...ride('r-now-2', 'train', ['Québec', 46.813, -71.208], `${addDays(today, 2)}T13:00`, `${addDays(today, 2)}T16:16`, 'VIA Rail', 'Train 25', 'Sample ride, not booked yet.'), confirmation: '', booked: false }]),
          [addDays(today, 2), addDays(today, 3), addDays(today, 3)],
        ),
      ],
    },
    {
      id: 'm-tokyo', title: 'Tokyo for the snow season', kind: 'trip', place: 'Tokyo', country: 'Japan', lat: 35.68, lng: 139.69,
      start: day(0), end: day(8), palette: 1,
      story: 'Sample upcoming trip. A few days of ramen and neon, two in the snow, then back to Kyoto in winter.',
      shots: [],
      flights: [leg('m-tokyo-f1', 'both', 'SA 412', 'LHR', 'HND', `${day(0)}T09:40`, `${day(0)}T23:28`, '23A, 23B'), leg('m-tokyo-f2', 'both', 'SA 413', 'KIX', 'LHR', `${day(8)}T17:15`, `${day(9)}T06:45`, '31E, 31F')],
      stays: [stay('m-tokyo-h', 'Shinjuku Garden Hotel', 'Tokyo', day(0), day(4)), { ...stay('m-tokyo-h2', 'Snow Monkey Ryokan', 'Nagano', day(4), day(6), 'Sample hotel, not booked yet'), confirmation: '', booked: false }],
      cities: [
        toBookAt(town('c-tokyo', 'Tokyo', 'Japan', 35.681, 139.767, day(0), day(4), 'Sample notes. Four nights, no fixed plan before noon.', false, [
          ['teamLab Planets', 'culture', 35.649, 139.79, 'Barefoot through rooms of light and water. Book a morning slot.'],
          ['Tsukiji Outer Market', 'food', 35.665, 139.771, 'Breakfast sushi and grilled scallops on the street.'],
          ['Shibuya Sky', 'sight', 35.658, 139.702, 'The rooftop over the crossing, timed for sunset.'],
          ['Meiji Shrine', 'sight', 35.676, 139.699, 'A forest in the middle of the city.'],
          ['Golden Gai', 'night', 35.694, 139.705, 'Six-seat bars down alleys you have to turn sideways for.'],
        ], [ride('r-tokyo-1', 'train', ['Haneda Airport', 35.549, 139.785], `${day(1)}T00:20`, `${day(1)}T00:48`, 'Keikyu', 'Airport Express', 'Sample ride into the city.')]), ['teamLab Planets']),
        town('c-nagano', 'Nagano', 'Japan', 36.649, 138.195, day(4), day(6), 'Sample notes. Snow monkeys and an outdoor bath.', false, [
          ['Jigokudani Monkey Park', 'nature', 36.733, 138.462, 'Monkeys in a hot spring. A half-hour walk through the snow to reach them.'],
          ['Zenko-ji', 'culture', 36.662, 138.188, 'Find the key in the pitch-dark passage under the altar.'],
        ], [ride('r-nagano-1', 'train', ['Tokyo', 35.681, 139.767], `${day(4)}T09:24`, `${day(4)}T10:45`, 'JR East', 'Kagayaki 505', 'Sample ride. Reserved seats only on this one.')]),
        town('c-kyoto27', 'Kyoto', 'Japan', 35.011, 135.768, day(6), day(8), 'Sample notes. The same temples, this time under snow.', false, [
          ['Kinkaku-ji', 'culture', 35.039, 135.729, 'Gold pavilion with snow on the roof, if we are lucky.'],
          ['Gion', 'sight', 35.004, 135.775, 'Back to the lantern street from last time.'],
          ['Nishiki Market', 'food', 35.005, 135.765, 'Round two.'],
        ], [
          ride('r-kyoto27-1', 'train', ['Nagano', 36.649, 138.195], `${day(6)}T08:50`, `${day(6)}T10:02`, 'JR West', 'Thunderbird (via Kanazawa)', 'Sample ride. Change at Tsuruga.'),
          ride('r-kyoto27-2', 'bus', ['Kyoto Station', 34.985, 135.759], `${day(6)}T13:10`, `${day(6)}T13:35`, 'Kyoto City Bus', '205', 'Sample ride to the ryokan.'),
        ]),
      ],
    },
    {
      id: 'm-patagonia', title: 'Patagonia, finally', kind: 'trip', place: 'El Calafate', country: 'Argentina', lat: -50.34, lng: -72.26,
      start: p0, end: addDays(p0, 12), palette: 4,
      story: 'Sample upcoming trip. Nothing booked yet except the time off.',
      shots: [],
      cities: [
        town('c-calafate', 'El Calafate', 'Argentina', -50.338, -72.265, p0, addDays(p0, 5), 'Sample notes. The base for the glacier.', false, [
          ['Perito Moreno Glacier', 'nature', -50.495, -73.137, 'Walkways facing the ice wall. Stay for a calving.'],
        ]),
        town('c-chalten', 'El Chaltén', 'Argentina', -49.331, -72.886, addDays(p0, 5), addDays(p0, 12), 'Sample notes. A week of trails straight from the door.', false, [
          ['Laguna de los Tres', 'nature', -49.279, -72.985, 'The long day hike to the foot of Fitz Roy.'],
        ], [ride('r-chalten-1', 'bus', ['El Calafate', -50.338, -72.265], '', '', '', '', 'Sample ride. Not booked yet: about three hours by bus.')]),
      ],
    },
  ]
}

const RATIOS: [number, number][] = [[1200, 900], [900, 1200], [1200, 800], [1000, 1000], [1200, 900], [900, 1125]]

function build(): AllData {
  const moments: Moment[] = []
  const media: Media[] = []
  for (const s of seeds()) {
    const span = s.end ? Math.max(1, Math.round((+new Date(s.end) - +new Date(s.start)) / 86400000)) : 0
    const ids: string[] = []
    s.shots.forEach((caption, i) => {
      const [w, h] = RATIOS[(i + s.id.length) % RATIOS.length]
      const id = `${s.id}-p${i}`
      const url = scene(id, w, h, i % 3 === 2 ? undefined : s.palette)
      ids.push(id)
      media.push({
        id, moment_id: s.id, chapter_id: null, kind: 'photo', path: id, thumb_path: null, caption,
        taken_on: addDays(s.start, span ? Math.round((i / Math.max(1, s.shots.length - 1)) * span) : 0),
        width: w, height: h, bytes: 0, created_at: at, url, thumb_url: url,
      })
    })
    // Give the sample places a picture each from the trip's sample photos, as if you had picked them.
    let next = 0
    const cities = s.cities.map((c) => ({ ...c, spots: c.spots.map((sp) => ({ ...sp, photo_id: ids[next++] ?? null })) }))
    moments.push({
      id: s.id, title: s.title, kind: s.kind, place: s.place, country: s.country, lat: s.lat, lng: s.lng,
      start_date: s.start, end_date: s.end, story: s.story, cover_id: ids[0] ?? null,
      flights: s.flights ?? [], stays: s.stays ?? [], cities, spots: [], created_at: at,
    })
  }

  const chapters: Chapter[] = [
    {
      id: 'c-match', title: 'The match', platform: 'dating', happened_on: '2024-05-19', position: 0, created_at: at,
      note: 'Sample chapter. Swap in your own first messages: paste them, or add screenshots.',
      messages: [
        { from: 'a', text: 'Your third photo is clearly the summit of something. Which mountain, and did you cry on the way up?' },
        { from: 'b', text: 'Only twice. Bold opener for someone holding a fish in photo two.' },
        { from: 'a', text: 'That fish and I have both moved on.' },
        { from: 'b', text: 'Good. Tell me the best trip you have ever taken, in one sentence.' },
        { from: 'a', text: 'Night train, no plan, wrong city, best noodles of my life.' },
        { from: 'b', text: 'Okay. You can stay.' },
      ],
    },
    {
      id: 'c-insta', title: 'Moving to Instagram', platform: 'instagram', happened_on: '2024-05-27', position: 1, created_at: at,
      note: 'Sample chapter. Import an Instagram export file here to bring in the real thread.',
      messages: [
        { from: 'b', text: 'Found you. Your feed is 80% airport windows.' },
        { from: 'a', text: 'Yours is 80% food you did not finish.' },
        { from: 'b', text: 'I finish the good ones.' },
        { from: 'a', text: 'Then let me pick somewhere good.' },
      ],
    },
    {
      id: 'c-plan', title: 'Planning the first date', platform: 'imessage', happened_on: '2024-06-05', position: 2, created_at: at,
      note: 'Sample chapter.',
      messages: [
        { from: 'a', text: 'Saturday. Seven. The ramen place with the terrible sign.' },
        { from: 'b', text: 'The one that looks closed?' },
        { from: 'a', text: 'That is how you know.' },
        { from: 'b', text: 'I will be the one looking for the door.' },
        { from: 'a', text: 'I will be the one already holding it.' },
      ],
    },
  ]

  return {
    settings: {
      name_a: 'Saura',
      name_b: 'Sabrina',
      together_since: '2024-06-08',
      // Made-up dates so the counters have something to count.
      special_dates: [
        { id: 'd-bday', label: 'A birthday (sample)', date: '1995-02-17', kind: 'birthday' },
        { id: 'd-first', label: 'First trip together (sample)', date: '2025-03-14', kind: 'special' },
      ],
      home_place: '',
      home_lat: null,
      home_lng: null,
    },
    moments,
    media,
    chapters,
  }
}

export const demoData = build

/** Sample journal entries for demo mode. The photo ids are the generated pictures of the sample trips. */
export function demoJournal(): { id: string; moment_id: string; date: string; title: string; text: string; photo_ids: string[]; scanned?: boolean; updated_at: string }[] {
  return [
    {
      id: 'j-lisbon-1', moment_id: 'm-lisbon', date: '2025-03-14', title: 'It rained before we landed', photo_ids: ['m-lisbon-p0'], updated_at: at,
      text: 'Sample entry. The plane came down through cloud so thick we never saw the river. By the time we had found the flat it was properly raining, the kind that comes sideways up the hill.\n\nWe gave up on the plan by four o’clock and went looking for somewhere dry instead. That turned out to be a café with six tables and a man who brought us custard tarts without being asked.\n\nRule for the week, agreed over the second round: no umbrellas, no complaining, and one new café for every viewpoint the weather takes away.',
    },
    {
      id: 'j-lisbon-2', moment_id: 'm-lisbon', date: '2025-03-16', title: 'The viewpoint, between showers', photo_ids: ['m-lisbon-p2', 'm-lisbon-p4'], scanned: true, updated_at: at,
      text: 'Sample entry, as if read from a handwritten page. Twenty minutes of sun. We ran for the miradouro and got there with the whole city steaming under us, roofs the colour of the tarts.\n\nSomeone was playing a guitar badly. Nobody minded. We stayed until the next cloud arrived and then walked down slowly, on purpose, getting wet.\n\nTram 28 back, standing, holding on. Best day so far.',
    },
    {
      id: 'j-kyoto-1', moment_id: 'm-kyoto', date: '2025-04-03', title: 'Six in the morning by the canal', photo_ids: ['m-kyoto-p0', 'm-kyoto-p3'], updated_at: at,
      text: 'Sample entry. Jet lag had us awake at five, which turned out to be the trick. The canal was empty except for a heron and one old man sweeping petals off his step, which seemed a hopeless job.\n\nWe walked the whole length without saying much. Petals on the water, petals in our hair, the first coffee from a vending machine.',
    },
  ]
}
