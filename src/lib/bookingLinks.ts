import type { Mode, Settings } from './types'

/** What the links are built from: a saved trip fits this, and so does a plan still in the Planner. */
export interface BookPlan {
  start_date: string
  end_date: string | null
  flights: { from: string; to: string; from_city: string; to_city: string; depart: string; number: string }[]
  cities: { name: string; country: string; arrive: string; leave: string; transports: { mode: Mode }[] }[]
}

/**
 * Ready-made links to the sites where a trip gets booked, filled in with the trip's own cities
 * and dates: flights, places to stay, trains and buses between cities, and things to do.
 * These are the sites' ordinary public search addresses; nothing is booked from here and no
 * account or key is involved. If a site changes its address format the link still opens the
 * site, just without the search filled in.
 */

export interface BookLink {
  site: string
  url: string
  /** The site whose logo to show, when it is not simply the link's own address. */
  domain?: string
}

export interface BookGroup {
  kind: 'flight' | 'stay' | 'ride' | 'do'
  title: string
  detail: string
  links: BookLink[]
}

const q = encodeURIComponent
const yymmdd = (d: string) => d.slice(2, 4) + d.slice(5, 7) + d.slice(8, 10)

/** The national rail operator, where there is an obvious one to book with directly. */
const RAIL: [RegExp, string, string][] = [
  [/canada/i, 'VIA Rail', 'https://www.viarail.ca/en'],
  [/united states|usa/i, 'Amtrak', 'https://www.amtrak.com'],
  [/united kingdom|england|scotland|wales/i, 'National Rail', 'https://www.nationalrail.co.uk'],
  [/france/i, 'SNCF Connect', 'https://www.sncf-connect.com/en-en'],
  [/germany/i, 'Deutsche Bahn', 'https://www.bahn.com/en'],
  [/italy/i, 'Trenitalia', 'https://www.trenitalia.com/en.html'],
  [/spain/i, 'Renfe', 'https://www.renfe.com/es/en'],
  [/switzerland/i, 'SBB', 'https://www.sbb.ch/en'],
  [/netherlands/i, 'NS', 'https://www.ns.nl/en'],
  [/austria/i, 'ÖBB', 'https://www.oebb.at/en'],
  [/portugal/i, 'CP', 'https://www.cp.pt/passageiros/en'],
  [/japan/i, 'Shinkansen (smartEX)', 'https://smart-ex.jp/en/'],
  [/india/i, 'IRCTC', 'https://www.irctc.co.in'],
  [/south korea|korea/i, 'Korail', 'https://www.letskorail.com/ebizbf/EbizBfTicketSearch.do'],
  [/sweden/i, 'SJ', 'https://www.sj.se/en'],
]

function flightLinks(from: string, to: string, date: string, codes?: [string, string]): BookLink[] {
  const links: BookLink[] = [{ site: 'Google Flights', url: `https://www.google.com/travel/flights?q=${q(`Flights from ${from} to ${to} on ${date} one way`)}` }]
  if (codes) {
    links.push({ site: 'Skyscanner', url: `https://www.skyscanner.net/transport/flights/${codes[0].toLowerCase()}/${codes[1].toLowerCase()}/${yymmdd(date)}/` })
    links.push({ site: 'Kayak', url: `https://www.kayak.com/flights/${codes[0]}-${codes[1]}/${date}` })
    links.push({ site: 'Trip.com', url: `https://www.trip.com/flights/showfarefirst?dcity=${codes[0].toLowerCase()}&acity=${codes[1].toLowerCase()}&ddate=${date}&triptype=ow&class=y&quantity=2` })
  } else {
    links.push({ site: 'Trip.com', url: 'https://www.trip.com/flights/' })
  }
  return links
}

export function bookingLinks(m: BookPlan, settings: Settings): BookGroup[] {
  const groups: BookGroup[] = []
  const cities = m.cities
  if (!cities.length) return groups
  const first = cities[0]
  const last = cities[cities.length - 1]
  const end = m.end_date ?? m.start_date
  const home = settings.home_place.trim()

  // Flights: the ones already on the trip (to look them up or rebook), else out and back from home.
  const seen = new Set<string>()
  for (const f of m.flights) {
    const key = `${f.from}|${f.to}|${f.depart.slice(0, 10)}`
    if (seen.has(key) || f.from.length !== 3 || f.to.length !== 3) continue
    seen.add(key)
    groups.push({ kind: 'flight', title: `${f.from_city || f.from} to ${f.to_city || f.to}`, detail: `${f.depart.slice(0, 10)}${f.number ? `, ${f.number}` : ''}`, links: flightLinks(f.from_city || f.from, f.to_city || f.to, f.depart.slice(0, 10), [f.from, f.to]) })
  }
  if (!m.flights.length && home) {
    groups.push({ kind: 'flight', title: `${home} to ${first.name}`, detail: m.start_date, links: flightLinks(home, first.name, m.start_date) })
    if (end !== m.start_date) groups.push({ kind: 'flight', title: `${last.name} to ${home}`, detail: end, links: flightLinks(last.name, home, end) })
  }

  // A place to stay in each city where you spend a night.
  for (const c of cities) {
    if (!c.arrive || !c.leave || c.leave <= c.arrive) continue
    const place = `${c.name}, ${c.country}`
    groups.push({
      kind: 'stay',
      title: `Stay in ${c.name}`,
      detail: `${c.arrive} to ${c.leave}`,
      links: [
        { site: 'Booking.com', url: `https://www.booking.com/searchresults.html?ss=${q(place)}&checkin=${c.arrive}&checkout=${c.leave}&group_adults=2&no_rooms=1` },
        { site: 'Airbnb', url: `https://www.airbnb.com/s/${q(place)}/homes?checkin=${c.arrive}&checkout=${c.leave}&adults=2` },
        { site: 'Trip.com', url: `https://www.trip.com/hotels/list?cityName=${q(c.name)}&checkin=${c.arrive.replace(/-/g, '/')}&checkout=${c.leave.replace(/-/g, '/')}&adult=2` },
        { site: 'Hotels.com', url: `https://www.hotels.com/Hotel-Search?destination=${q(place)}&startDate=${c.arrive}&endDate=${c.leave}&adults=2` },
        { site: 'Google Hotels', url: `https://www.google.com/travel/search?q=${q(`hotels in ${place}`)}` },
      ],
    })
  }

  // Getting from each city to the next.
  for (let i = 1; i < cities.length; i++) {
    const a = cities[i - 1]
    const b = cities[i]
    const mode = b.transports[0]?.mode
    const links: BookLink[] = [
      { site: 'Rome2rio (all ways)', url: `https://www.rome2rio.com/map/${q(`${a.name}, ${a.country}`)}/${q(`${b.name}, ${b.country}`)}` },
      { site: 'Google Maps transit', domain: 'maps.google.com', url: `https://www.google.com/maps/dir/?api=1&origin=${q(`${a.name}, ${a.country}`)}&destination=${q(`${b.name}, ${b.country}`)}&travelmode=transit` },
    ]
    const rail = a.country === b.country ? RAIL.find(([re]) => re.test(b.country)) : undefined
    if (rail && mode !== 'flight' && mode !== 'car') links.push({ site: rail[1], url: rail[2] })
    if (mode === 'flight') links.push(...flightLinks(a.name, b.name, b.arrive))
    if (mode === 'car') links.push({ site: 'Rental cars (Kayak)', url: `https://www.kayak.com/cars/${q(a.name)}/${a.leave || b.arrive}/${b.arrive}` })
    groups.push({ kind: 'ride', title: `${a.name} to ${b.name}`, detail: b.arrive, links })
  }

  // Tours, tickets and tables in each city.
  for (const c of cities) {
    groups.push({
      kind: 'do',
      title: `Things to do in ${c.name}`,
      detail: c.arrive && c.leave ? `${c.arrive} to ${c.leave}` : '',
      links: [
        { site: 'GetYourGuide', url: `https://www.getyourguide.com/s/?q=${q(c.name)}` },
        { site: 'Viator', url: `https://www.viator.com/searchResults/all?text=${q(c.name)}` },
        { site: 'Tripadvisor', url: `https://www.tripadvisor.com/Search?q=${q(`${c.name} ${c.country}`)}` },
        { site: 'Ticketmaster (concerts)', url: `https://www.ticketmaster.com/search?q=${q(c.name)}` },
        { site: 'OpenTable (restaurants)', url: `https://www.opentable.com/s?term=${q(c.name)}&dateTime=${c.arrive || m.start_date}T19%3A00&covers=2` },
      ],
    })
  }
  return groups
}
