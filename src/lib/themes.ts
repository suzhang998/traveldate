import { hashStr, mulberry32 } from './util'

/**
 * A background picture for a trip or celebration that has no photo of its own yet, chosen from
 * what its title and story say: "Christmas in Québec" gets pines and snow, "Anniversary dinner"
 * gets hearts, a beach week gets sea and sun. The pictures are drawn here as small SVG scenes,
 * so nothing is downloaded and they work offline. A cover photo, once there is one, replaces it.
 */

export type Theme = 'christmas' | 'newyear' | 'snow' | 'beach' | 'mountain' | 'romance' | 'birthday' | 'food' | 'music' | 'city' | 'autumn' | 'blossom' | 'roadtrip' | 'journey' | 'party'

/** Checked against the title first, then the story; the earliest match in the text wins. */
const WORDS: [Theme, RegExp][] = [
  ['christmas', /\b(christmas|xmas|noel|santa|advent|yule|holiday market)\b/],
  ['newyear', /\b(new year|new years|nye|countdown|fireworks|hogmanay)\b/],
  ['romance', /\b(anniversary|honeymoon|valentine|valentines|proposal|engagement|wedding|date night|romantic)\b/],
  ['birthday', /\b(birthday|bday|turning \d+)\b/],
  ['snow', /\b(snow|ski|skiing|snowboard|winter|ice|glacier|aurora|northern lights|igloo|sledding|husky)\b/],
  ['beach', /\b(beach|island|islands|sea|ocean|surf|coast|tropical|summer|snorkel|lagoon|riviera|bay)\b/],
  ['mountain', /\b(mountain|mountains|hike|hiking|trek|trekking|alps|camping|national park|lake|canyon|patagonia|trail)\b/],
  ['autumn', /\b(autumn|fall colours|fall colors|foliage|harvest|thanksgiving|halloween)\b/],
  ['blossom', /\b(spring|cherry blossom|sakura|blossom|tulip|easter)\b/],
  ['music', /\b(concert|festival|gig|show|tour|opera|musical|band)\b/],
  ['food', /\b(food|dinner|lunch|brunch|wine|tasting|restaurant|foodie|street food|cooking)\b/],
  ['roadtrip', /\b(road trip|roadtrip|drive|driving|campervan|route \d+)\b/],
  ['city', /\b(city|weekend in|downtown|skyline|museum|museums|shopping)\b/],
]

export const THEME_NAMES: Record<Theme, string> = {
  christmas: 'Christmas', newyear: 'New Year', snow: 'Snow and winter', beach: 'Sea and sun', mountain: 'Mountains', romance: 'Romance', birthday: 'Birthday',
  food: 'Food and drink', music: 'Music', city: 'City', autumn: 'Autumn', blossom: 'Spring', roadtrip: 'Road trip', journey: 'Journey', party: 'Celebration',
}

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’']/g, '')

export function themeOf(title: string, story: string, kind: 'trip' | 'celebration'): Theme {
  for (const text of [plain(title), plain(story)]) {
    let best: { theme: Theme; at: number } | null = null
    for (const [theme, re] of WORDS) {
      const at = text.search(re)
      if (at >= 0 && (!best || at < best.at)) best = { theme, at }
    }
    if (best) return best.theme
  }
  return kind === 'celebration' ? 'party' : 'journey'
}

/* ───────── The scenes ───────── */

type Rand = () => number
const W = 800
const H = 450
const n = (v: number) => v.toFixed(1)
const sky = (a: string, b: string) => `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/>`
const dots = (r: Rand, count: number, fill: string, maxR = 3, top = 0, bottom = H) =>
  Array.from({ length: count }, () => `<circle cx="${n(r() * W)}" cy="${n(top + r() * (bottom - top))}" r="${n(0.8 + r() * maxR)}" fill="${fill}" opacity="${n(0.5 + r() * 0.5)}"/>`).join('')
const pine = (x: number, base: number, h: number, fill: string) =>
  `<g fill="${fill}"><path d="M${n(x)} ${n(base - h)} L${n(x + h * 0.3)} ${n(base - h * 0.55)} L${n(x - h * 0.3)} ${n(base - h * 0.55)}Z"/><path d="M${n(x)} ${n(base - h * 0.75)} L${n(x + h * 0.4)} ${n(base - h * 0.22)} L${n(x - h * 0.4)} ${n(base - h * 0.22)}Z"/><path d="M${n(x)} ${n(base - h * 0.5)} L${n(x + h * 0.5)} ${n(base)} L${n(x - h * 0.5)} ${n(base)}Z"/></g>`
const ridge = (r: Rand, base: number, height: number, fill: string, peaks = 6) => {
  let d = `M0 ${H} L0 ${n(base)}`
  for (let i = 1; i <= peaks * 2; i++) d += ` L${n((i / (peaks * 2)) * W)} ${n(base - (i % 2 ? height * (0.5 + r() * 0.5) : height * r() * 0.25))}`
  return `<path d="${d} L${W} ${H}Z" fill="${fill}"/>`
}
const skyline = (r: Rand, base: number, fill: string, lit: string, tall = 150) => {
  let out = ''
  for (let x = -10; x < W; ) {
    const w = 34 + r() * 46
    const h = 40 + r() * tall
    out += `<rect x="${n(x)}" y="${n(base - h)}" width="${n(w)}" height="${n(h + 4)}" fill="${fill}"/>`
    for (let wy = base - h + 10; wy < base - 10; wy += 16) for (let wx = x + 7; wx < x + w - 8; wx += 12) if (r() < 0.45) out += `<rect x="${n(wx)}" y="${n(wy)}" width="5" height="7" fill="${lit}" opacity="0.9"/>`
    x += w + 3
  }
  return out
}
const heart = (x: number, y: number, s: number, fill: string, rot: number) =>
  `<path transform="translate(${n(x)} ${n(y)}) rotate(${n(rot)}) scale(${n(s)})" d="M0 6 C-12 -4 -6 -14 0 -6 C6 -14 12 -4 0 6Z" fill="${fill}"/>`
const burst = (x: number, y: number, rad: number, stroke: string) =>
  `<g stroke="${stroke}" stroke-width="3" stroke-linecap="round">${Array.from({ length: 14 }, (_, i) => {
    const a = (i / 14) * Math.PI * 2
    return `<path d="M${n(x + Math.cos(a) * rad * 0.35)} ${n(y + Math.sin(a) * rad * 0.35)} L${n(x + Math.cos(a) * rad)} ${n(y + Math.sin(a) * rad)}"/>`
  }).join('')}</g>`
const confetti = (r: Rand, count: number, colors: string[]) =>
  Array.from({ length: count }, () => {
    const x = r() * W
    const y = r() * H
    return `<rect x="${n(x)}" y="${n(y)}" width="${n(8 + r() * 12)}" height="${n(5 + r() * 6)}" rx="2" fill="${colors[Math.floor(r() * colors.length)]}" transform="rotate(${n(r() * 180)} ${n(x)} ${n(y)})" opacity="0.92"/>`
  }).join('')

const SCENES: Record<Theme, (r: Rand) => string> = {
  christmas: (r) =>
    sky('#0e2147', '#1f3f6e') +
    dots(r, 70, '#ffffff', 2.4) +
    `<path d="M400 46 l9 20 22 2 -17 14 6 21 -20 -12 -20 12 6 -21 -17 -14 22 -2z" fill="#ffc83d"/>` +
    `<ellipse cx="400" cy="470" rx="560" ry="120" fill="#f4f8ff"/>` +
    [70, 190, 330, 480, 610, 740].map((x, i) => pine(x + r() * 20, 372 + (i % 2) * 14, 120 + r() * 90, i % 2 ? '#17a777' : '#0f7f5c')).join('') +
    `<path d="M0 120 Q200 190 400 130 T800 120" fill="none" stroke="#f4f8ff" stroke-width="2" opacity="0.6"/>` +
    ['#ff4f8b', '#ffc83d', '#2f8bff', '#1ac49a', '#ff8a3d'].map((c, i) => [0, 1, 2].map((k) => `<circle cx="${40 + (i * 3 + k) * 52}" cy="${n(150 + Math.sin((i * 3 + k) * 0.8) * 22)}" r="7" fill="${c}"/>`).join('')).join(''),
  newyear: (r) =>
    sky('#15123d', '#40206f') +
    dots(r, 40, '#ffffff', 1.6, 0, 250) +
    burst(170, 120, 78, '#ffc83d') +
    burst(430, 90, 62, '#ff4f8b') +
    burst(640, 150, 86, '#2fd3b0') +
    burst(320, 200, 44, '#8fb8ff') +
    skyline(r, 450, '#0d0b29', '#ffc83d'),
  snow: (r) => sky('#9fd0ff', '#eaf5ff') + `<circle cx="640" cy="96" r="46" fill="#fff6cf"/>` + ridge(r, 330, 190, '#d7e9fb') + ridge(r, 380, 130, '#ffffff', 5) + dots(r, 60, '#ffffff', 3) + [90, 230, 700].map((x) => pine(x, 430, 90, '#3f79b8')).join(''),
  beach: (r) =>
    sky('#59c2ff', '#fff0c2') +
    `<circle cx="610" cy="120" r="58" fill="#ffc83d"/>` +
    `<rect y="250" width="${W}" height="110" fill="#2f8bff"/>` +
    [270, 296, 322].map((y) => `<path d="M0 ${y} q25 -10 50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0" fill="none" stroke="#bfe0ff" stroke-width="3" opacity="0.8"/>`).join('') +
    `<path d="M0 350 Q400 318 800 352 V450 H0Z" fill="#ffd98a"/>` +
    `<path d="M150 380 q10 -120 30 -170" fill="none" stroke="#7a4b1f" stroke-width="10" stroke-linecap="round"/>` +
    [-70, -35, 0, 35, 70].map((a) => `<path d="M180 210 q${n(40 * Math.cos((a * Math.PI) / 180) + 30)} ${n(-30 + r() * 10)} ${n(95 * Math.cos((a * Math.PI) / 180))} ${n(20 + 60 * Math.abs(Math.sin((a * Math.PI) / 180)))}" fill="none" stroke="#17a777" stroke-width="12" stroke-linecap="round"/>`).join(''),
  mountain: (r) => sky('#ff9d5c', '#ffe6b8') + `<circle cx="560" cy="150" r="54" fill="#fff3c4"/>` + ridge(r, 300, 170, '#8f7cf7') + ridge(r, 350, 140, '#5a47c9', 5) + ridge(r, 410, 90, '#1d1a4d', 7) + [60, 130, 690, 750].map((x) => pine(x, 440, 80, '#12102f')).join(''),
  romance: (r) => sky('#ff4f8b', '#ffc1d8') + Array.from({ length: 26 }, () => heart(r() * W, r() * H, 1.4 + r() * 3.6, r() < 0.5 ? '#ffffff' : '#ffe0ec', -25 + r() * 50)).join('') + heart(400, 220, 9, '#fff', 0),
  birthday: (r) =>
    sky('#7a5cff', '#ff6fa3') +
    confetti(r, 60, ['#ffc83d', '#ffffff', '#2fd3b0', '#8fd0ff']) +
    [
      [250, 150, '#ffc83d'],
      [400, 110, '#2fd3b0'],
      [550, 160, '#ff8a3d'],
    ]
      .map(([x, y, c]) => `<path d="M${x} ${Number(y) + 62} q-14 70 6 190" fill="none" stroke="#fff" stroke-width="2" opacity="0.8"/><ellipse cx="${x}" cy="${y}" rx="50" ry="62" fill="${c}"/><ellipse cx="${Number(x) - 16}" cy="${Number(y) - 22}" rx="10" ry="16" fill="#fff" opacity="0.45"/>`)
      .join(''),
  food: (r) =>
    sky('#ff8a3d', '#ffc83d') +
    Array.from({ length: 8 }, (_, i) => `<rect x="${i * 100}" y="0" width="50" height="${H}" fill="#fff" opacity="0.12"/>`).join('') +
    Array.from({ length: 5 }, (_, i) => `<rect x="0" y="${i * 100}" width="${W}" height="50" fill="#fff" opacity="0.12"/>`).join('') +
    [
      [220, 240, 96],
      [560, 200, 76],
      [420, 360, 58],
    ]
      .map(([x, y, s]) => `<circle cx="${x}" cy="${y}" r="${s}" fill="#fff"/><circle cx="${x}" cy="${y}" r="${n(s * 0.68)}" fill="none" stroke="#ffd9b0" stroke-width="5"/><circle cx="${n(x + (r() - 0.5) * 20)}" cy="${n(y + (r() - 0.5) * 20)}" r="${n(s * 0.3)}" fill="${r() < 0.5 ? '#ff4f8b' : '#1ac49a'}"/>`)
      .join('') +
    `<path d="M90 150 v180 M76 150 v50 q14 22 28 0 v-50" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round"/>`,
  music: (r) =>
    sky('#15123d', '#6a4df0') +
    [120, 300, 500, 680].map((x, i) => `<path d="M${x} 0 L${n(x - 150 + i * 30)} ${H} L${n(x + 90 + i * 30)} ${H}Z" fill="${['#ff4f8b', '#ffc83d', '#2fd3b0', '#8fb8ff'][i]}" opacity="0.28"/>`).join('') +
    Array.from({ length: 9 }, () => {
      const x = 60 + r() * 680
      const y = 70 + r() * 200
      return `<g fill="#fff" stroke="#fff" opacity="0.9"><ellipse cx="${n(x)}" cy="${n(y)}" rx="10" ry="7"/><path d="M${n(x + 9)} ${n(y)} v-44 l22 -8" fill="none" stroke-width="4" stroke-linecap="round"/></g>`
    }).join('') +
    Array.from({ length: 22 }, (_, i) => `<circle cx="${n(i * 38 + r() * 14)}" cy="${n(430 - r() * 26)}" r="${n(22 + r() * 10)}" fill="#0d0b29"/>`).join(''),
  city: (r) => sky('#ff8a5c', '#7a5cff') + `<circle cx="600" cy="210" r="70" fill="#ffd27a" opacity="0.9"/>` + skyline(r, 390, '#4a3bb0', '#ffe9a8', 190) + skyline(r, 450, '#1d1a4d', '#ffc83d', 130),
  autumn: (r) =>
    sky('#ffd98a', '#ff9d5c') +
    [140, 400, 660].map((x) => `<rect x="${x - 9}" y="230" width="18" height="230" fill="#6b3d1a"/><circle cx="${x}" cy="200" r="${n(90 + r() * 30)}" fill="${['#e5484d', '#ff8a3d', '#c2410c'][Math.floor(r() * 3)]}"/>`).join('') +
    Array.from({ length: 40 }, () => {
      const x = r() * W
      const y = r() * H
      return `<ellipse cx="${n(x)}" cy="${n(y)}" rx="9" ry="5" fill="${['#e5484d', '#ffc83d', '#c2410c', '#ff8a3d'][Math.floor(r() * 4)]}" transform="rotate(${n(r() * 180)} ${n(x)} ${n(y)})"/>`
    }).join('') +
    `<rect y="420" width="${W}" height="30" fill="#b45309"/>`,
  blossom: (r) =>
    sky('#bfe6ff', '#ffe3ef') +
    `<path d="M-20 120 Q250 150 420 90 T820 60" fill="none" stroke="#5b3a29" stroke-width="12" stroke-linecap="round"/><path d="M300 128 q60 60 40 150 M560 84 q-10 70 50 120" fill="none" stroke="#5b3a29" stroke-width="7" stroke-linecap="round"/>` +
    Array.from({ length: 70 }, () => {
      const x = r() * W
      const y = 30 + r() * 300
      return `<circle cx="${n(x)}" cy="${n(y)}" r="${n(6 + r() * 9)}" fill="${r() < 0.6 ? '#ff9ec2' : '#ffffff'}" opacity="0.92"/>`
    }).join('') +
    dots(r, 30, '#ff7fb0', 3, 300, H),
  roadtrip: (r) =>
    sky('#59c2ff', '#ffe6b8') +
    `<circle cx="400" cy="210" r="60" fill="#ffc83d"/>` +
    ridge(r, 250, 70, '#8f7cf7', 5) +
    `<path d="M0 250 H${W} V${H} H0Z" fill="#1ac49a"/>` +
    `<path d="M370 250 L430 250 L640 450 L160 450Z" fill="#2b2850"/>` +
    [0, 1, 2, 3].map((i) => `<path d="M400 ${262 + i * i * 14} l0 ${10 + i * 12}" stroke="#ffc83d" stroke-width="${3 + i * 2.4}" stroke-linecap="round"/>`).join('') +
    [80, 700].map((x) => pine(x, 330, 70, '#0f7f5c')).join(''),
  journey: (r) =>
    sky('#2f8bff', '#8fc6ff') +
    [
      [120, 110, 1],
      [560, 70, 1.3],
      [330, 330, 0.9],
      [690, 300, 1.1],
    ]
      .map(([x, y, s]) => `<g fill="#fff" opacity="0.9" transform="translate(${x} ${y}) scale(${s})"><ellipse cx="0" cy="0" rx="60" ry="22"/><ellipse cx="-26" cy="-14" rx="30" ry="22"/><ellipse cx="22" cy="-20" rx="36" ry="28"/></g>`)
      .join('') +
    `<path d="M70 360 Q400 ${n(40 + r() * 60)} 730 190" fill="none" stroke="#fff" stroke-width="4" stroke-dasharray="2 14" stroke-linecap="round"/>` +
    `<g transform="translate(730 190) rotate(-24)" fill="#1d1a4d"><path d="M-34 0 L26 -7 Q40 0 26 7Z"/><path d="M-4 -3 L-20 -30 L-8 -30 L12 -4Z"/><path d="M-4 3 L-20 30 L-8 30 L12 4Z"/><path d="M-30 -2 L-40 -16 L-33 -16 L-24 -2Z"/></g>` +
    `<circle cx="70" cy="360" r="9" fill="#ffc83d" stroke="#1d1a4d" stroke-width="4"/>`,
  party: (r) => sky('#ffc83d', '#ff9d5c') + confetti(r, 80, ['#ff4f8b', '#7a5cff', '#ffffff', '#1ac49a', '#2f8bff']) + burst(400, 210, 110, '#ffffff'),
}

const cache = new Map<string, string>()

/** The scene as an image address, the same every time for the same trip. */
export function themeImage(theme: Theme, seed: string): string {
  const key = `${theme}|${seed}`
  let url = cache.get(key)
  if (!url) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">${SCENES[theme](mulberry32(hashStr(key)))}</svg>`
    url = `data:image/svg+xml,${encodeURIComponent(svg)}`
    cache.set(key, url)
  }
  return url
}

/** The background for a trip that has no cover photo. */
export function themeFor(m: { id: string; title: string; story: string; kind: 'trip' | 'celebration' }): { theme: Theme; image: string } {
  const theme = themeOf(m.title, m.story, m.kind)
  return { theme, image: themeImage(theme, m.id) }
}
