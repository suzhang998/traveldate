/**
 * Fits text to the journal's pages by measuring it.
 *
 * A page of the book is laid out off-screen with the very same markup and styles the book uses
 * (the page sizes everything from its own width, so one measurement holds for every screen), and
 * paragraphs are poured in until the page is full. A paragraph that does not fit is split at the
 * last word that does, after a sentence if one ends close by. Measuring, not counting characters,
 * is what keeps wide letters, capitals and Chinese or Japanese text from running off the page.
 */

export interface FirstPage {
  kind: 'story' | 'entry'
  heading?: string
  epigraph?: string
  date?: string
  title?: string
  /** One per print on the page: its caption, or '' for none. */
  prints?: string[]
}

const W = 400
const H = (W * 4) / 3
/** The text stops above the page number: the page's bottom padding (11% of its width) and a little air. */
const LIMIT = H - W * 0.11 - W * 0.025

let host: HTMLDivElement | null = null
function stage(): HTMLDivElement {
  if (host?.isConnected) return host
  host = document.createElement('div')
  host.className = 'journalpage'
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = `position:absolute;left:-9999px;top:0;width:${W}px;height:${H}px;visibility:hidden;pointer-events:none;contain:layout style`
  document.body.append(host)
  return host
}

const el = (tag: string, cls = '', text = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text) e.textContent = text
  return e
}

/** A page as the book draws it, empty of text. Returns the page and the box the paragraphs go into. */
function makePage(first: FirstPage | null, kind: FirstPage['kind']): { face: HTMLElement; body: HTMLElement } {
  const face = el('div', 'jface')
  face.style.cssText = `position:relative;inset:auto;width:${W}px;height:${H}px`
  const page = el('div', `jpage jpage-text ${kind === 'entry' ? 'jpage-entry' : ''}`)
  if (first?.kind === 'story') {
    if (first.heading) page.append(el('h3', 'jhead', first.heading))
    if (first.epigraph) page.append(el('p', 'jepigraph', first.epigraph))
  } else if (first) {
    const head = el('header', 'jentry-head')
    head.append(el('p', 'jdate', first.date))
    if (first.title) head.append(el('h3', 'jhead', first.title))
    page.append(head)
    const prints = first.prints ?? []
    if (prints.length) {
      const box = el('div', `jprints jprints-${Math.min(prints.length, 4)} is-tilted`)
      for (const caption of prints) {
        const fig = el('figure')
        fig.append(el('img'))
        if (caption) fig.append(el('figcaption', '', caption))
        box.append(fig)
      }
      page.append(box)
    }
  }
  const body = el('div', `jbody ${first ? 'has-cap' : ''}`)
  page.append(body)
  face.append(page)
  return { face, body }
}

const CJK = '\\u1100-\\u11ff\\u2e80-\\u9fff\\uac00-\\ud7af\\uf900-\\ufaff\\uff00-\\uffef'
const TOKENS = new RegExp(`[${CJK}]|[^\\s${CJK}]+\\s*|\\s+`, 'g')

const cache = new Map<string, string[][]>()

/** The text, page by page: each page a list of paragraphs. The first page may come back empty when its prints leave no room. */
export function flow(text: string, first: FirstPage, fontsReady: boolean): string[][] {
  const key = JSON.stringify([first, text, fontsReady])
  const hit = cache.get(key)
  if (hit) return hit
  const root = stage()
  const queue = text.split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean)
  const pages: string[][] = []
  let guard = 0
  while (queue.length && guard++ < 400) {
    const isFirst = pages.length === 0
    const { face, body } = makePage(isFirst ? first : null, first.kind)
    root.replaceChildren(face)
    const top = face.getBoundingClientRect().top
    const fits = () => body.getBoundingClientRect().bottom - top <= LIMIT
    const here: string[] = []
    while (queue.length) {
      const p = el('p', '', queue[0])
      body.append(p)
      if (fits()) {
        here.push(queue.shift()!)
        continue
      }
      // Too long for what is left of the page: find the most words that fit.
      const tokens = queue[0].match(TOKENS) ?? [queue[0]]
      let lo = 0
      let hi = tokens.length - 1
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2)
        p.textContent = tokens.slice(0, mid).join('')
        if (fits()) lo = mid
        else hi = mid - 1
      }
      let take = tokens.slice(0, lo).join('')
      // Three lines at least, so a page does not end on a stray line of a new paragraph.
      p.textContent = take
      const lines = lo ? Math.round(p.getBoundingClientRect().height / (parseFloat(getComputedStyle(p).lineHeight) || 20)) : 0
      if (lines >= (here.length ? 2 : 1)) {
        // End on a sentence when one finishes in the last stretch of what fits.
        const stop = Math.max(...['. ', '! ', '? ', '。', '！', '？', '.” ', '.’ '].map((m) => (take.lastIndexOf(m) >= 0 ? take.lastIndexOf(m) + m.trimEnd().length : -1)))
        if (stop > take.length * 0.82 && stop < take.length) take = take.slice(0, stop)
        here.push(take.trim())
        queue[0] = queue[0].slice(take.length).trim()
        if (!queue[0]) queue.shift()
      } else if (!here.length && !isFirst) {
        // Nothing fits on an empty page (one enormous unbreakable word): take it anyway so the book can go on.
        here.push(queue.shift()!)
      }
      break
    }
    pages.push(here)
  }
  root.replaceChildren()
  if (!pages.length) pages.push([])
  if (cache.size > 300) cache.clear()
  cache.set(key, pages)
  return pages
}
