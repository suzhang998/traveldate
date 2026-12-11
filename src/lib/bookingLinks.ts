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

/**
 * Where to look for a flight: comparison sites, with the airports and dates filled in where the
 * site allows. `codes` are the two airports when they are known; `back` is the date of the flight
 * home, for a return ticket. Without a `from` (no home city set) only the destination is filled in.
 */
export function flightLinks(from: string, to: string, date: string, codes?: [string, string], back?: string): BookLink[] {
  const ask = `Flights ${from ? `from ${from} ` : ''}to ${to} on ${date}${back ? ` through ${back}` : ' one way'}`
  const google: BookLink = { site: 'Google Flights', url: `https://www.google.com/travel/flights?q=${q(ask)}` }
  if (!codes) return [google, { site: 'Skyscanner', url: 'https://www.skyscanner.net/flights' }, { site: 'Trip.com', url: 'https://www.trip.com/flights/' }]
  const [a, b] = codes
  return [
    { site: 'Skyscanner', url: `https://www.skyscanner.net/transport/flights/${a.toLowerCase()}/${b.toLowerCase()}/${yymmdd(date)}/${back ? `${yymmdd(back)}/` : ''}` },
    { site: 'Trip.com', url: `https://www.trip.com/flights/showfarefirst?dcity=${a.toLowerCase()}&acity=${b.toLowerCase()}&ddate=${date}${back ? `&rdate=${back}&triptype=rt` : '&triptype=ow'}&class=y&quantity=2` },
    google,
    { site: 'KAYAK', url: `https://www.kayak.com/flights/${a}-${b}/${date}${back ? `/${back}` : ''}` },
  ]
}

/** Where Trainline sells train tickets. */
const EUROPE = /United Kingdom|Ireland|France|Italy|Spain|Germany|Netherlands|Belgium|Switzerland|Austria|Portugal|Czech|Sweden|Denmark|Norway|Luxembourg|Poland|Hungary/i

/** Where to book a bed in a city for given nights. */
export function stayLinks(city: string, country: string, arrive: string, leave: string): BookLink[] {
  const place = country ? `${city}, ${country}` : city
  return [
    { site: 'Airbnb', url: `https://www.airbnb.com/s/${q(place)}/homes?checkin=${arrive}&checkout=${leave}&adults=2` },
    { site: 'Booking.com', url: `https://www.booking.com/searchresults.html?ss=${q(place)}&checkin=${arrive}&checkout=${leave}&group_adults=2&no_rooms=1` },
    { site: 'Trip.com', url: `https://www.trip.com/hotels/list?cityName=${q(city)}&checkin=${arrive.replace(/-/g, '/')}&checkout=${leave.replace(/-/g, '/')}&adult=2` },
    { site: 'Hotels.com', url: `https://www.hotels.com/Hotel-Search?destination=${q(place)}&startDate=${arrive}&endDate=${leave}&adults=2` },
    { site: 'Google Hotels', url: `https://www.google.com/travel/search?q=${q(`hotels in ${place}`)}` },
  ]
}

/**
 * Where to book the way from one city to the next, by how you mean to travel. Trains lead with
 * the country's rail operator, buses with the bus sites. Bus sites and rail operators use their
 * own station codes, so those links open the site and you pick the stations there; Rome2rio and
 * Google Maps open with the two cities filled in.
 */
export function rideLinks(a: { name: string; country: string; leave?: string }, b: { name: string; country: string }, date: string, mode?: Mode): BookLink[] {
  const from = a.country ? `${a.name}, ${a.country}` : a.name
  const to = b.country ? `${b.name}, ${b.country}` : b.name
  if (mode === 'flight') return flightLinks(a.name, b.name, date)
  const links: BookLink[] = []
  const rail = !a.country || a.country === b.country ? RAIL.find(([re]) => re.test(b.country)) : undefined
  if (mode === 'bus') links.push({ site: 'Busbud', url: 'https://www.busbud.com/en' }, { site: 'FlixBus', url: 'https://www.flixbus.com' })
  if (rail && mode !== 'car' && mode !== 'bus' && mode !== 'ferry') links.push({ site: rail[1], url: rail[2] })
  if (mode === 'train' && EUROPE.test(`${a.country} ${b.country}`)) links.push({ site: 'Trainline', url: 'https://www.thetrainline.com' })
  if (mode === 'ferry') links.push({ site: 'Direct Ferries', url: 'https://www.directferries.com' })
  if (mode === 'car') links.push({ site: 'KAYAK car hire', url: `https://www.kayak.com/cars/${q(a.name)}/${a.leave || date}/${date}` })
  links.push({ site: 'Rome2rio', url: `https://www.rome2rio.com/map/${q(from)}/${q(to)}` })
  if (!mode || mode === 'train' || mode === 'other' || mode === 'metro') links.push({ site: 'Busbud', url: 'https://www.busbud.com/en' })
  links.push({ site: 'Google Maps', domain: 'maps.google.com', url: `https://www.google.com/maps/dir/?api=1&origin=${q(from)}&destination=${q(to)}&travelmode=${mode === 'car' ? 'driving' : 'transit'}` })
  return links
}

/** Where to book a table or a ticket for one place. */
export function placeLinks(name: string, city: string, food: boolean, date?: string): BookLink[] {
  return [
    ...(food ? [{ site: 'OpenTable', url: `https://www.opentable.com/s?term=${q(`${name} ${city}`)}${date ? `&dateTime=${date}T19%3A00` : ''}&covers=2` }] : [{ site: 'GetYourGuide', url: `https://www.getyourguide.com/s/?q=${q(`${name} ${city}`)}` }, { site: 'Viator', url: `https://www.viator.com/searchResults/all?text=${q(`${name} ${city}`)}` }]),
    { site: 'Google', url: `https://www.google.com/search?q=${q(`${name} ${city} book tickets`)}` },
  ]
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
    groups.push({ kind: 'stay', title: `Stay in ${c.name}`, detail: `${c.arrive} to ${c.leave}`, links: stayLinks(c.name, c.country, c.arrive, c.leave) })
  }

  // Getting from each city to the next.
  for (let i = 1; i < cities.length; i++) {
    const a = cities[i - 1]
    const b = cities[i]
    const links = rideLinks(a, b, b.arrive, b.transports[0]?.mode)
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
