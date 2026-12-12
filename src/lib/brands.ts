/**
 * Which company a booking belongs to, so its own logo can be shown beside it.
 *
 * No logo is stored in this project. A logo is the company's own website icon, fetched by the
 * browser when the page shows it (see components/logo.tsx). This file only maps names and
 * airline codes to the company's website.
 */

export interface Brand {
  name: string
  domain: string
}

/** Airline websites by two-letter flight code ("AC 314" is Air Canada). */
const AIRLINE_SITES: Record<string, string> = {
  AC: 'aircanada.com', WS: 'westjet.com', PD: 'flyporter.com', TS: 'airtransat.com', F8: 'flyflair.com',
  AA: 'aa.com', DL: 'delta.com', UA: 'united.com', AS: 'alaskaair.com', B6: 'jetblue.com', WN: 'southwest.com', NK: 'spirit.com', F9: 'flyfrontier.com', HA: 'hawaiianairlines.com',
  BA: 'britishairways.com', VS: 'virginatlantic.com', AF: 'airfrance.com', KL: 'klm.com', LH: 'lufthansa.com', LX: 'swiss.com', OS: 'austrian.com', SN: 'brusselsairlines.com',
  IB: 'iberia.com', VY: 'vueling.com', TP: 'flytap.com', AZ: 'ita-airways.com', SK: 'flysas.com', AY: 'finnair.com', DY: 'norwegian.com', FI: 'icelandair.com', EI: 'aerlingus.com',
  FR: 'ryanair.com', U2: 'easyjet.com', W6: 'wizzair.com', LO: 'lot.com', A3: 'aegeanair.com', TK: 'turkishairlines.com',
  EK: 'emirates.com', QR: 'qatarairways.com', EY: 'etihad.com', SV: 'saudia.com', AI: 'airindia.com', '6E': 'goindigo.in',
  SQ: 'singaporeair.com', CX: 'cathaypacific.com', JL: 'jal.co.jp', NH: 'ana.co.jp', KE: 'koreanair.com', OZ: 'flyasiana.com',
  CA: 'airchina.com', MU: 'ceair.com', CZ: 'csair.com', HU: 'hainanairlines.com', BR: 'evaair.com', CI: 'china-airlines.com',
  TG: 'thaiairways.com', MH: 'malaysiaairlines.com', GA: 'garuda-indonesia.com', PR: 'philippineairlines.com', VN: 'vietnamairlines.com', AK: 'airasia.com',
  QF: 'qantas.com', NZ: 'airnewzealand.com', VA: 'virginaustralia.com', JQ: 'jetstar.com',
  LA: 'latamairlines.com', AV: 'avianca.com', AM: 'aeromexico.com', CM: 'copaair.com', ET: 'ethiopianairlines.com', MS: 'egyptair.com', SA: 'flysaa.com', AT: 'royalairmaroc.com',
}

/** Companies recognised by name: where trips get booked, hotel groups, and rail, bus and ferry operators. */
const BRANDS: [RegExp, string, string][] = [
  // Booking sites and travel agencies
  [/\btrip\.com\b/i, 'Trip.com', 'trip.com'],
  [/\bairbnb\b/i, 'Airbnb', 'airbnb.com'],
  [/\bbooking\.com\b/i, 'Booking.com', 'booking.com'],
  [/\bexpedia\b/i, 'Expedia', 'expedia.com'],
  [/\bhotels\.com\b/i, 'Hotels.com', 'hotels.com'],
  [/\bagoda\b/i, 'Agoda', 'agoda.com'],
  [/\bvrbo\b/i, 'Vrbo', 'vrbo.com'],
  [/\bhostelworld\b/i, 'Hostelworld', 'hostelworld.com'],
  [/\bkayak\b/i, 'Kayak', 'kayak.com'],
  [/\bskyscanner\b/i, 'Skyscanner', 'skyscanner.net'],
  [/\bpriceline\b/i, 'Priceline', 'priceline.com'],
  [/\bmakemytrip\b/i, 'MakeMyTrip', 'makemytrip.com'],
  [/\bcleartrip\b/i, 'Cleartrip', 'cleartrip.com'],
  [/\bkiwi\.com\b/i, 'Kiwi.com', 'kiwi.com'],
  [/\bedreams\b/i, 'eDreams', 'edreams.com'],
  [/\bhopper\b/i, 'Hopper', 'hopper.com'],
  [/\btravelocity\b/i, 'Travelocity', 'travelocity.com'],
  [/\borbitz\b/i, 'Orbitz', 'orbitz.com'],
  [/\bflighthub\b/i, 'FlightHub', 'flighthub.com'],
  [/\bcheapoair\b/i, 'CheapOair', 'cheapoair.com'],
  [/\bflight centre\b/i, 'Flight Centre', 'flightcentre.ca'],
  [/\bgoogle flights\b/i, 'Google Flights', 'google.com'],
  // Tickets and tables
  [/\bticketmaster\b/i, 'Ticketmaster', 'ticketmaster.com'],
  [/\beventbrite\b/i, 'Eventbrite', 'eventbrite.com'],
  [/\bstubhub\b/i, 'StubHub', 'stubhub.com'],
  [/\bgetyourguide\b/i, 'GetYourGuide', 'getyourguide.com'],
  [/\bviator\b/i, 'Viator', 'viator.com'],
  [/\bopentable\b/i, 'OpenTable', 'opentable.com'],
  // Hotel groups
  [/\b(marriott|sheraton|westin|courtyard|ritz[- ]carlton|le m[eé]ridien|delta hotels)\b/i, 'Marriott', 'marriott.com'],
  [/\b(hilton|doubletree|hampton inn|conrad|waldorf)\b/i, 'Hilton', 'hilton.com'],
  [/\b(hyatt|andaz)\b/i, 'Hyatt', 'hyatt.com'],
  [/\b(holiday inn|intercontinental|crowne plaza|kimpton|ihg)\b/i, 'IHG', 'ihg.com'],
  [/\bfairmont\b/i, 'Fairmont', 'fairmont.com'],
  [/\b(novotel|ibis|sofitel|mercure|pullman)\b/i, 'Accor', 'all.accor.com'],
  [/\bfour seasons\b/i, 'Four Seasons', 'fourseasons.com'],
  [/\bbest western\b/i, 'Best Western', 'bestwestern.com'],
  [/\bradisson\b/i, 'Radisson', 'radissonhotels.com'],
  [/\b(wyndham|ramada|days inn|super 8)\b/i, 'Wyndham', 'wyndhamhotels.com'],
  // Rail, bus, ferry
  [/\bvia rail\b|^via$/i, 'VIA Rail', 'viarail.ca'],
  [/\bamtrak\b/i, 'Amtrak', 'amtrak.com'],
  [/\bflixbus\b/i, 'FlixBus', 'flixbus.com'],
  [/\bgreyhound\b/i, 'Greyhound', 'greyhound.com'],
  [/\bmegabus\b/i, 'Megabus', 'megabus.com'],
  [/\bgo transit\b/i, 'GO Transit', 'gotransit.com'],
  [/\bup express\b/i, 'UP Express', 'upexpress.com'],
  [/\borl[eé]ans express\b/i, 'Orléans Express', 'orleansexpress.com'],
  [/\bbc ferries\b/i, 'BC Ferries', 'bcferries.com'],
  [/\beurostar\b/i, 'Eurostar', 'eurostar.com'],
  [/\b(sncf|tgv|ouigo)\b/i, 'SNCF', 'sncf-connect.com'],
  [/\b(deutsche bahn|db)\b/i, 'Deutsche Bahn', 'bahn.com'],
  [/\btrenitalia\b/i, 'Trenitalia', 'trenitalia.com'],
  [/\bitalo\b/i, 'Italo', 'italotreno.com'],
  [/\brenfe\b/i, 'Renfe', 'renfe.com'],
  [/\bsbb\b/i, 'SBB', 'sbb.ch'],
  [/\b[öo]bb\b/i, 'ÖBB', 'oebb.at'],
  [/\bnational rail\b/i, 'National Rail', 'nationalrail.co.uk'],
  [/\blner\b/i, 'LNER', 'lner.co.uk'],
  [/\btrainline\b/i, 'Trainline', 'thetrainline.com'],
  [/\bjr (east|west|central)\b|\bshinkansen\b/i, 'JR', 'jreast.co.jp'],
  [/\birctc\b|\bindian railways\b/i, 'IRCTC', 'irctc.co.in'],
  [/\bkorail\b|\bktx\b/i, 'Korail', 'letskorail.com'],
  [/\buber\b/i, 'Uber', 'uber.com'],
  [/\blyft\b/i, 'Lyft', 'lyft.com'],
]

/** Names offered in the "Booked with" fields. Anything else can still be typed. */
export const BOOKED_WITH = ['Trip.com', 'Airbnb', 'Booking.com', 'Expedia', 'Hotels.com', 'Agoda', 'Vrbo', 'Hostelworld', 'Kayak', 'Skyscanner', 'Priceline', 'MakeMyTrip', 'The airline', 'The hotel']

/** The first known company named in a piece of text, or null. */
export function brandIn(text: string | null | undefined): Brand | null {
  const t = (text ?? '').trim()
  if (!t) return null
  for (const [re, name, domain] of BRANDS) if (re.test(t)) return { name, domain }
  return null
}

/** The airline of a flight, from its number ("AC 314") or, failing that, its name. */
export function airlineBrand(number: string, airline: string): Brand | null {
  const code = number.trim().toUpperCase().match(/^([A-Z]\d|\d[A-Z]|[A-Z]{2})\s*\d/)?.[1]
  const domain = code ? AIRLINE_SITES[code] : undefined
  return domain ? { name: airline.trim() || code!, domain } : brandIn(airline)
}

/** The website a link goes to, without "www." */
export function siteDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/**
 * Each booking company's main brand colour, by website: [colour, text colour that reads on it].
 * Used to tint a company's link and its initial when its logo has not loaded. The logo itself is
 * always the company's own, fetched from its site; nothing here redraws it. The values are close
 * to the companies' published colours, not official swatches.
 */
const SITE_COLORS: Record<string, [string, string]> = {
  'apple.com': ['#1d1d1f', '#fff'],
  'calendar.google.com': ['#4285f4', '#fff'],
  'airbnb.com': ['#ff385c', '#fff'],
  'booking.com': ['#003b95', '#fff'],
  'trip.com': ['#3264ff', '#fff'],
  'hotels.com': ['#d6002a', '#fff'],
  'expedia.com': ['#191e3b', '#fddb32'],
  'agoda.com': ['#5392f9', '#fff'],
  'google.com': ['#4285f4', '#fff'],
  'maps.google.com': ['#34a853', '#fff'],
  'skyscanner.net': ['#0770e3', '#fff'],
  'kayak.com': ['#ff690f', '#fff'],
  'rome2rio.com': ['#de007b', '#fff'],
  'busbud.com': ['#1a7fc1', '#fff'],
  'flixbus.com': ['#73d700', '#1d1a4d'],
  'thetrainline.com': ['#00a88f', '#fff'],
  'directferries.com': ['#1f3c88', '#fff'],
  'getyourguide.com': ['#ff5533', '#fff'],
  'viator.com': ['#186b6d', '#fff'],
  'tripadvisor.com': ['#34e0a1', '#1d1a4d'],
  'opentable.com': ['#da3743', '#fff'],
  'ticketmaster.com': ['#026cdf', '#fff'],
  'viarail.ca': ['#ffcb05', '#1d1a4d'],
  'amtrak.com': ['#1b5faa', '#fff'],
  'nationalrail.co.uk': ['#003366', '#fff'],
  'sncf-connect.com': ['#0c131f', '#8de8fe'],
  'bahn.com': ['#ec0016', '#fff'],
  'trenitalia.com': ['#d7001c', '#fff'],
  'renfe.com': ['#8a0f61', '#fff'],
  'sbb.ch': ['#eb0000', '#fff'],
  'ns.nl': ['#ffc917', '#003082'],
  'oebb.at': ['#e2002a', '#fff'],
  'cp.pt': ['#3a8a2e', '#fff'],
  'smart-ex.jp': ['#0072bc', '#fff'],
  'irctc.co.in': ['#213d77', '#fff'],
  'letskorail.com': ['#0054a6', '#fff'],
  'sj.se': ['#2b2b2b', '#fff'],
}

/** A company's brand colour and a text colour that reads on it, or null for a site not listed. */
export function brandColor(domain: string): { bg: string; fg: string } | null {
  const hit = SITE_COLORS[domain.toLowerCase().replace(/^www\./, '')]
  return hit ? { bg: hit[0], fg: hit[1] } : null
}
