import type { ColorName } from './colors'
import { normCountry } from './geo'

export interface Region {
  id: string
  label: string
  color: ColorName
}

export const REGIONS: Region[] = [
  { id: 'na', label: 'North America', color: 'violet' },
  { id: 'sa', label: 'South America', color: 'jade' },
  { id: 'eu', label: 'Europe', color: 'azure' },
  { id: 'af', label: 'Africa', color: 'sun' },
  { id: 'me', label: 'Middle East', color: 'tangerine' },
  { id: 'as', label: 'Asia', color: 'pink' },
  { id: 'oc', label: 'Oceania', color: 'jade' },
]

// Names as the map spells them, plus small countries the map leaves out. Central America and the
// Caribbean sit with North America; Turkey with the Middle East; the Caucasus with Asia.
const LISTS: Record<string, string> = {
  na: 'Canada; United States of America; Mexico; Greenland; Bahamas; Belize; Costa Rica; Cuba; Dominican Rep.; Dominican Republic; El Salvador; Guatemala; Haiti; Honduras; Jamaica; Nicaragua; Panama; Puerto Rico; Trinidad and Tobago; Barbados; Saint Lucia; Antigua and Barbuda; Grenada; Aruba; Curaçao; Bermuda; Cayman Islands; Dominica; Saint Kitts and Nevis; Saint Vincent and the Grenadines; Turks and Caicos Islands; Guadeloupe; Martinique',
  sa: 'Argentina; Bolivia; Brazil; Chile; Colombia; Ecuador; Falkland Is.; Guyana; Paraguay; Peru; Suriname; Uruguay; Venezuela; French Guiana',
  eu: 'Albania; Austria; Belarus; Belgium; Bosnia and Herz.; Bulgaria; Croatia; Cyprus; N. Cyprus; Czechia; Denmark; Estonia; Finland; France; Germany; Greece; Hungary; Iceland; Ireland; Italy; Kosovo; Latvia; Lithuania; Luxembourg; Macedonia; North Macedonia; Moldova; Montenegro; Netherlands; Norway; Poland; Portugal; Romania; Russia; Serbia; Slovakia; Slovenia; Spain; Sweden; Switzerland; Ukraine; United Kingdom; Malta; Monaco; Andorra; Liechtenstein; San Marino; Vatican City; Faroe Islands; Gibraltar',
  af: "Algeria; Angola; Benin; Botswana; Burkina Faso; Burundi; Cameroon; Central African Rep.; Chad; Congo; Côte d'Ivoire; Dem. Rep. Congo; Djibouti; Egypt; Eq. Guinea; Eritrea; Ethiopia; Gabon; Gambia; Ghana; Guinea; Guinea-Bissau; Kenya; Lesotho; Liberia; Libya; Madagascar; Malawi; Mali; Mauritania; Morocco; Mozambique; Namibia; Niger; Nigeria; Rwanda; S. Sudan; South Sudan; Senegal; Sierra Leone; Somalia; Somaliland; South Africa; Sudan; Tanzania; Togo; Tunisia; Uganda; W. Sahara; Zambia; Zimbabwe; eSwatini; Mauritius; Seychelles; Cape Verde; Comoros; São Tomé and Príncipe; Réunion",
  me: 'Iran; Iraq; Israel; Jordan; Kuwait; Lebanon; Oman; Palestine; Qatar; Saudi Arabia; Syria; Turkey; United Arab Emirates; Yemen; Bahrain',
  as: 'Afghanistan; Armenia; Azerbaijan; Bangladesh; Bhutan; Brunei; Cambodia; China; Georgia; India; Indonesia; Japan; Kazakhstan; Kyrgyzstan; Laos; Malaysia; Mongolia; Myanmar; Nepal; North Korea; Pakistan; Philippines; South Korea; Sri Lanka; Taiwan; Tajikistan; Thailand; Timor-Leste; Turkmenistan; Uzbekistan; Vietnam; Singapore; Maldives; Hong Kong; Macau; Macao',
  oc: 'Australia; Fiji; New Caledonia; New Zealand; Papua New Guinea; Solomon Is.; Solomon Islands; Vanuatu; Samoa; Tonga; French Polynesia; Cook Islands; Palau; Guam; Micronesia; Kiribati; Tuvalu; Nauru',
}

const INDEX = new Map<string, string>()
for (const [id, list] of Object.entries(LISTS)) for (const name of list.split('; ')) INDEX.set(name.toLowerCase(), id)

/** The region a country belongs to, or null when it is not in the list. */
export function regionOf(country: string): string | null {
  return INDEX.get(normCountry(country)) ?? INDEX.get(country.trim().toLowerCase()) ?? null
}

export interface RegionCount extends Region {
  countries: string[]
}

/** Visited countries grouped by region, plus anything that could not be placed. */
export function byRegion(countries: string[]): { regions: RegionCount[]; elsewhere: string[] } {
  const regions: RegionCount[] = REGIONS.map((r) => ({ ...r, countries: [] }))
  const elsewhere: string[] = []
  for (const c of countries) {
    const id = regionOf(c)
    const r = regions.find((x) => x.id === id)
    if (r) r.countries.push(c)
    else elsewhere.push(c)
  }
  return { regions, elsewhere }
}
