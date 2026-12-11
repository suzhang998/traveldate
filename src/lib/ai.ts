import type { Mode, SpotKind } from './types'

/**
 * The planning assistant: Google's Gemini API, called straight from the browser.
 *
 * The API key is typed into Settings and kept in this browser only. It is deliberately NOT read
 * from the site's build settings: anything built into the page is public, and Google blocks
 * Gemini keys it finds published. What is sent to Google: what you type in the chat, your three
 * travel preferences, and the names, dates and cities of your upcoming trips (so it can avoid
 * clashes). Nothing else from the site.
 *
 * Speed: the conversation runs on the fastest model the key offers (Flash-Lite) with thinking
 * turned down, and never writes the plan. Only once you confirm does one slower call, on the
 * stronger Flash model, write the full plan.
 */

const KEY = 'ai:gemini-key'
const MODEL = 'ai:gemini-model'
const BASE = 'https://generativelanguage.googleapis.com/v1beta'

const read = (k: string) => {
  try {
    return window.localStorage.getItem(k) ?? ''
  } catch {
    return ''
  }
}
const write = (k: string, v: string) => {
  try {
    if (v) window.localStorage.setItem(k, v)
    else window.localStorage.removeItem(k)
  } catch {
    /* storage off */
  }
}

export const getAiKey = () => read(KEY)
export const setAiKey = (key: string) => {
  write(KEY, key.trim())
  write(`${MODEL}:chat`, '')
  write(`${MODEL}:build`, '')
  write(`${MODEL}:search`, '')
  write(`${MODEL}:read`, '')
}
/** The models in use, once each has answered: a fast one for the conversation, a stronger one to write the plan. */
export const getAiModel = () => [...new Set([read(`${MODEL}:chat`), read(`${MODEL}:build`)].filter(Boolean))].join(' and ')

/** Three things the two of you like in a trip, typed above the chat and kept in this browser. */
export const PREF_QUESTIONS = [
  { label: 'What do you love on a trip?', hint: 'Street food, viewpoints, Christmas markets' },
  { label: 'What pace suits you?', hint: 'Slow mornings, one big thing a day' },
  { label: 'Anything to keep in mind?', hint: 'Mid-range budget, no long hikes' },
]
export function getAiPrefs(): string[] {
  try {
    const list = JSON.parse(read('ai:prefs') || '[]')
    return PREF_QUESTIONS.map((_, i) => (typeof list[i] === 'string' ? list[i] : ''))
  } catch {
    return PREF_QUESTIONS.map(() => '')
  }
}
export const setAiPrefs = (prefs: string[]) => write('ai:prefs', prefs.some((p) => p.trim()) ? JSON.stringify(prefs.map((p) => p.trim().slice(0, 140))) : '')

export interface AiPlace {
  name: string
  kind: SpotKind
  day: number // which day of the stay in this city (1 = arrival day), 0 for any day
  note: string
}
export interface AiCity {
  name: string
  country: string
  nights: number
  arrive_by: Mode
  stay: string
  places: AiPlace[]
}
export interface AiPlan {
  title: string
  start_date: string // YYYY-MM-DD, or '' to keep the planner's date
  cities: AiCity[]
}
export interface AiTurn {
  role: 'user' | 'model'
  text: string
}

export class AiError extends Error {}
/** Google Search could not be used with this key: not in its plan, or its search allowance is spent. */
export class NoSearch extends AiError {
  constructor(
    message: string,
    /** True when the key's plan has no search at all, false when today's allowance is merely used up. */
    public notInPlan: boolean,
  ) {
    super(message)
  }
}

/** Google's own error sentence, quoted after ours so the exact state of the key is visible. */
const googleSaid = (body: string): string => {
  try {
    const said = String(JSON.parse(body)?.error?.message ?? '').trim().slice(0, 200)
    return said ? ` Google’s message: “${said}”` : ''
  } catch {
    return ''
  }
}

const explain = (status: number, body: string): string => {
  if (status === 400 && /API key not valid|API_KEY_INVALID/i.test(body)) return 'Google did not accept that API key. Check it in Settings.'
  // 402: the key's Google project is linked to a prepaid billing account with no credit left. Such a project is not on the free tier.
  if (status === 402) return `Google says this key’s project is on prepaid billing with no credit (error 402), so it is not using the free tier. In Google AI Studio, create a new key in a new project that has no billing account, then replace the key in Settings.${googleSaid(body)}`
  if (status === 403 && /free tier/i.test(body)) return 'Google says the free tier is not available for this key’s project (403). In Google AI Studio, create a new key in a new project, then replace the key in Settings.'
  if (status === 403) return 'Google refused the request (403). The key may be blocked or restricted, or the Gemini API is not enabled for it.'
  // "limit: 0" is Google's way of saying this feature or model is not part of the key's plan at all.
  if (status === 429 && /limit:\s*0\b/i.test(body)) return `This is not included in this key’s plan (Google reports an allowance of 0 for it).${googleSaid(body)}`
  if (status === 429) return `The allowance for this key is used up for now. Wait a minute and try again; the daily limit resets overnight.${googleSaid(body)}`
  if (status >= 500) return 'Gemini is having trouble right now. Try again in a moment.'
  return `Gemini answered with error ${status}.${googleSaid(body)}`
}

/** Text models this key can use, best first: the newest plain "flash" model, then older ones, then "lite". */
export async function listModels(key = getAiKey()): Promise<string[]> {
  if (!key) throw new AiError('No Gemini API key yet. Add one in Settings.')
  const res = await fetch(`${BASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } })
  if (!res.ok) throw new AiError(explain(res.status, await res.text().catch(() => '')))
  const all = ((await res.json())?.models ?? []) as { name: string; supportedGenerationMethods?: string[] }[]
  const rank = (name: string): number | null => {
    const m = name.match(/^gemini-(\d+(?:\.\d+)?)-flash(-lite)?(-latest)?$/)
    if (m) return Number(m[1]) * 10 - (m[2] ? 5 : 0)
    if (name === 'gemini-flash-latest') return 5
    return null // previews, image, audio, live and pro models are left out
  }
  return all
    .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .filter((n) => rank(n) != null)
    .sort((a, b) => rank(b)! - rank(a)!)
}

/**
 * Checks a key the way the chat will use it: lists its models, then sends one tiny real message.
 * Listing alone is not enough, because a key whose project has a billing problem can still list
 * models and only fails when asked to answer. Returns the model that answered.
 */
export async function testKey(key: string): Promise<string> {
  const all = await listModels(key)
  const lite = all.filter((m) => m.includes('lite'))
  const models = [...lite, ...all.filter((m) => !m.includes('lite'))].slice(0, 3) // the chat's own order: lightest first
  if (!models.length) throw new AiError('The key works, but it has no Gemini text model available.')
  let last = ''
  for (const model of models) {
    const res = await fetch(`${BASE}/models/${model}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply with the word OK.' }] }], generationConfig: { maxOutputTokens: 16 } }) })
    if (res.ok) return model
    last = explain(res.status, await res.text().catch(() => ''))
    if (res.status === 400 || res.status === 402 || res.status === 403) break // the key or its project, not the model
  }
  throw new AiError(last)
}

const KINDS: SpotKind[] = ['sight', 'food', 'nature', 'culture', 'night', 'other']
const MODES: Mode[] = ['train', 'bus', 'car', 'ferry', 'metro', 'flight', 'other']

/** What the assistant is told besides the conversation. */
export interface AiContext {
  facts: string // today's date, who is travelling, where they live
  prefs: string[] // their three travel preferences
  trips: string // their trips already planned, one per line, or ''
}

export interface ChatAnswer {
  reply: string
  suggestions: string[]
  /** This reply lays out the trip in words and asks whether to add it. */
  confirm: boolean
  /** They have just said yes to that: time to write the plan. */
  create: boolean
  /** The code of an existing trip ("T1") when the proposal is to add places to it, not to make a new trip. */
  mergeInto: string
  model: string
}

/** A place to add to an existing trip: which of its cities, and on which day. */
export interface AiAddition {
  city: string
  date: string // YYYY-MM-DD, or '' for no particular day
  name: string
  kind: SpotKind
  note: string
}

const CHAT_SCHEMA = {
  type: 'OBJECT',
  properties: { reply: { type: 'STRING' }, suggestions: { type: 'ARRAY', items: { type: 'STRING' } }, confirm: { type: 'BOOLEAN' }, create: { type: 'BOOLEAN' }, merge_into: { type: 'STRING' } },
  required: ['reply', 'suggestions', 'confirm', 'create', 'merge_into'],
}

const ADD_SCHEMA = {
  type: 'OBJECT',
  properties: {
    places: {
      type: 'ARRAY',
      items: { type: 'OBJECT', properties: { city: { type: 'STRING' }, date: { type: 'STRING' }, name: { type: 'STRING' }, kind: { type: 'STRING', enum: ['sight', 'food', 'nature', 'culture', 'night', 'other'] }, note: { type: 'STRING' } }, required: ['city', 'date', 'name', 'kind', 'note'] },
    },
  },
  required: ['places'],
}

const PLAN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    start_date: { type: 'STRING' },
    cities: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          country: { type: 'STRING' },
          nights: { type: 'INTEGER' },
          arrive_by: { type: 'STRING', enum: MODES },
          stay: { type: 'STRING' },
          places: {
            type: 'ARRAY',
            items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, kind: { type: 'STRING', enum: KINDS }, day: { type: 'INTEGER' }, note: { type: 'STRING' } }, required: ['name', 'kind', 'day', 'note'] },
          },
        },
        required: ['name', 'country', 'nights', 'arrive_by', 'stay', 'places'],
      },
    },
  },
  required: ['title', 'start_date', 'cities'],
}

const about = (ctx: AiContext) => `${ctx.facts}

${
  ctx.prefs.some((p) => p.trim())
    ? `THEIR TRAVEL PREFERENCES, in their own words. Treat these as given: plan around them without asking again, and let it show in what you choose.\n${PREF_QUESTIONS.map((q, i) => (ctx.prefs[i]?.trim() ? `- ${q.label} ${ctx.prefs[i].trim()}` : '')).filter(Boolean).join('\n')}`
    : 'They have not filled in their travel preferences yet.'
}

${
  ctx.trips
    ? `TRIPS THEY HAVE ALREADY PLANNED, each with a code in square brackets. They are away on these dates, in these places:\n${ctx.trips}\nA new trip must never overlap these dates. If they ask for a new trip on dates that clash, say which trip it clashes with and offer the nearest free dates instead.`
    : 'They have no other trips planned at the moment.'
}`

const chatRules = (ctx: AiContext) => `You are the trip-planning assistant inside a couple's private travel website. You plan a trip with them by chatting, the way a friend who knows travel would: back and forth, a little at a time. You do not write the detailed plan yourself; once they confirm, the website builds it from this conversation.

${about(ctx)}

HOW TO CHAT
- Plain text only, no markdown. Normal replies are one to three short sentences.
- Ask ONE question at a time and wait for the answer. Before proposing anything you need: where (or what kind of place), roughly when, and how many days. Ask about whatever is missing, one thing per message. If they say "you choose" or "surprise me", choose and move on.
- React to what they just said before asking the next thing. Be warm and specific. If their preferences are given, do not ask for them again; ask early if they are not.
- When you know where, when and how long, PROPOSE the trip in words: the dates, then one short line per city ("Lisbon, 3 nights: Belém, the Alfama viewpoints, a day in Sintra"), kept under about 90 words in all, and finish by asking if you should add it to their trips. Set "confirm" to true on that message.
- If they ask for a change, propose again with the change and ask again ("confirm" true).
- Only when they clearly say yes to your proposal ("yes", "looks good", "add it", "go ahead"): reply with one short sentence saying you are adding it, and set "create" to true. Never set "create" unless your previous message asked them to confirm and they agreed.
- ADDING TO A TRIP THEY ALREADY HAVE: if what they ask about falls on a day inside one of their planned trips (for example "what can we do on the 25th?" while they are away then), do not propose a new trip. Say where they already are that day, suggest two to five specific things to do there in words, and ask whether to add them to that trip on that day ("Shall I add these to "Christmas in Québec" for 25 December?"). On that message set "confirm" to true and "merge_into" to the trip's code, for example "T1". When they say yes, set "create" to true and keep "merge_into" set. You only ever add places to an existing trip; you never change its dates, cities, flights or stays.
- Only suggest real places you are confident exist. Do not invent opening hours, prices or bookings.

Always answer with one JSON object and nothing else: {"reply": string, "suggestions": string[], "confirm": boolean, "create": boolean, "merge_into": string}.
- "merge_into": the code of the existing trip you are proposing to add places to, otherwise "".
- "suggestions": two to four short answers they might tap in reply, each at most five words, written as they would say them ("Late May", "About a week", "You choose"). After a proposal include "Yes, add it" first.`

const planRules = (ctx: AiContext) => `You turn a finished trip-planning conversation into the trip itself, as JSON, for a couple's private travel website. Build exactly the trip they agreed to in the conversation: the same cities, order, dates and length, and the places that were mentioned, filled out with more good ones.

${about(ctx)}

Answer with one JSON object and nothing else: {"title": string, "start_date": string, "cities": [...]}.
- title: a short name for the trip. start_date: YYYY-MM-DD, the first day agreed in the conversation ("" only if no date was ever settled).
- cities: the cities where they sleep, in travel order. Use the city's common English name and its country. "nights" is how many nights they sleep there (the last city too). "arrive_by" is how they get there from the previous city: one of ${MODES.join(', ')}; use "flight" for the first city if they fly in. "stay" is a specific hotel only if one was agreed, otherwise "".
- cities[].places: real, specific places to visit, eat or do, 2 to 4 per full day, grouped sensibly by area and chosen to fit their preferences. "kind" is one of ${KINDS.join(', ')}. "day" is the day of the stay in that city (1 = the day they arrive, up to nights + 1), or 0 for no particular day. A day trip to somewhere nearby is a place, not a new city. "note" is one short practical line (why go, when, book ahead), or "".
- Only real places you are confident exist. Do not invent opening hours, prices or bookings.`

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

function unwrap(text: string): Record<string, unknown> | null {
  const raw = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
  try {
    const data = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1))
    return data && typeof data === 'object' ? data : null
  } catch {
    return null
  }
}

function toPlan(p: Record<string, unknown> | null): AiPlan | null {
  const cities: AiCity[] = Array.isArray(p?.cities)
    ? (p!.cities as Record<string, unknown>[])
        .filter((c) => str(c?.name))
        .slice(0, 12)
        .map((c) => ({
          name: str(c.name),
          country: str(c.country),
          nights: Math.max(0, Math.min(30, Math.round(Number(c.nights) || 0))),
          arrive_by: MODES.includes(c.arrive_by as Mode) ? (c.arrive_by as Mode) : 'train',
          stay: str(c.stay),
          places: (Array.isArray(c.places) ? (c.places as Record<string, unknown>[]) : [])
            .filter((s) => str(s?.name))
            .slice(0, 30)
            .map((s) => ({ name: str(s.name).slice(0, 60), kind: KINDS.includes(s.kind as SpotKind) ? (s.kind as SpotKind) : 'sight', day: Math.max(0, Math.round(Number(s.day) || 0)), note: str(s.note).slice(0, 200) })),
        }))
    : []
  return cities.length ? { title: str(p?.title), start_date: /^\d{4}-\d{2}-\d{2}$/.test(str(p?.start_date)) ? str(p?.start_date) : '', cities } : null
}

type Job = 'chat' | 'build'

/**
 * How hard the model is asked to think, fastest first. Model generations spell this differently
 * and some reject a level, so each spelling is tried once and the one that works is remembered.
 * `null` leaves thinking at the model's default; the last resort also drops the reply schema.
 */
const EFFORTS: Record<Job, (string | null)[]> = { chat: ['minimal', 'MINIMAL', 'low', 'LOW', null], build: ['low', 'LOW', null] }

/** Which of the key's models suit a job: the lightest for chatting, the strongest for writing the plan. */
const forJob = (models: string[], job: Job) => {
  const lite = models.filter((m) => m.includes('lite'))
  const full = models.filter((m) => !m.includes('lite'))
  return (job === 'chat' ? [...lite, ...full] : [...full, ...lite]).slice(0, 3)
}

async function call(job: Job, system: string, contents: unknown[], schema: unknown, temperature: number): Promise<{ text: string; model: string }> {
  const key = getAiKey()
  if (!key) throw new AiError('No Gemini API key yet. Add one in Settings.')
  const saved = read(`${MODEL}:${job}`)
  const models = saved ? [saved] : forJob(await listModels(key), job)
  if (!models.length) throw new AiError('This key has no Gemini text model available.')
  const efforts = EFFORTS[job]
  const steps = [...efforts.map((effort) => ({ effort, schema: true })), { effort: null, schema: false }]

  let last = ''
  for (const model of models) {
    const from = Math.min(Number(read(`ai:effort:${job}:${model}`)) || 0, steps.length - 1)
    for (let i = from; i < steps.length; i++) {
      const step = steps[i]
      const generationConfig = { responseMimeType: 'application/json', temperature, ...(step.schema ? { responseSchema: schema } : {}), ...(step.effort ? { thinkingConfig: { thinkingLevel: step.effort } } : {}) }
      const stop = new AbortController()
      const timer = window.setTimeout(() => stop.abort(), job === 'chat' ? 40000 : 90000)
      let res: Response
      try {
        res = await fetch(`${BASE}/models/${model}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig }), signal: stop.signal })
      } catch (e) {
        if (stop.signal.aborted) throw new AiError('Gemini took too long to answer. Try again in a moment.')
        throw e
      } finally {
        window.clearTimeout(timer)
      }
      if (res.ok) {
        const data = await res.json()
        const text = (data?.candidates?.[0]?.content?.parts ?? []).filter((p: { thought?: boolean }) => !p.thought).map((p: { text?: string }) => p.text ?? '').join('')
        if (!text) throw new AiError(data?.promptFeedback?.blockReason ? 'Gemini declined to answer that.' : 'Gemini sent back an empty answer. Try again.')
        write(`${MODEL}:${job}`, model)
        write(`ai:effort:${job}:${model}`, String(i))
        return { text, model }
      }
      const detail = await res.text().catch(() => '')
      last = explain(res.status, detail)
      // A 400 that is not about the key means this model dislikes a setting: try the next, plainer one.
      if (!(res.status === 400 && !/API key/i.test(detail))) break
    }
  }
  // The remembered model has gone away or run out: forget it and try again with whatever the key offers now.
  if (saved) {
    write(`${MODEL}:${job}`, '')
    return call(job, system, contents, schema, temperature)
  }
  throw new AiError(last || 'Gemini could not be reached.')
}

const turns = (history: AiTurn[]) => history.map((t) => ({ role: t.role, parts: [{ text: t.text }] }))

/** One turn of the conversation: a short reply, tap answers, and whether it is asking for or has got a yes. */
export async function askPlanner(history: AiTurn[], ctx: AiContext): Promise<ChatAnswer> {
  const { text, model } = await call('chat', chatRules(ctx), turns(history), CHAT_SCHEMA, 0.7)
  const data = unwrap(text)
  if (!data) return { reply: text.trim(), suggestions: [], confirm: false, create: false, mergeInto: '', model } // it answered in plain words; show them as they are
  return {
    reply: str(data.reply) || 'I did not get an answer I could use. Try asking again.',
    suggestions: (Array.isArray(data.suggestions) ? data.suggestions : []).map(str).filter((t) => t && t.length <= 40).slice(0, 4),
    confirm: data.confirm === true,
    create: data.create === true,
    mergeInto: str(data.merge_into).replace(/[^A-Za-z0-9]/g, '').toUpperCase(),
    model,
  }
}

/** After a yes: one slower call that writes the agreed trip out in full. */
export async function buildPlan(history: AiTurn[], ctx: AiContext): Promise<{ plan: AiPlan; model: string }> {
  // The conversation must end on a user turn for the model to answer it.
  const asked = [...turns(history), { role: 'user', parts: [{ text: 'Build the trip we agreed on now, as JSON.' }] }]
  const { text, model } = await call('build', planRules(ctx), asked, PLAN_SCHEMA, 0.5)
  const data = unwrap(text)
  const plan = toPlan((data?.plan as Record<string, unknown>) ?? data)
  if (!plan) throw new AiError('Gemini did not send back a plan I could read. Say “yes, add it” again to retry.')
  return { plan, model }
}

/**
 * After a yes to "add these to your existing trip": writes the agreed places out, each with the
 * city of that trip it belongs to and its day. `trip` is that trip's line from the context.
 */
export async function buildAdditions(history: AiTurn[], ctx: AiContext, trip: string): Promise<AiAddition[]> {
  const system = `You turn the end of a trip-planning conversation into a list of places to add to a trip the couple already has, as JSON, for their private travel website.

${about(ctx)}

THE TRIP TO ADD TO:
${trip}

Write out the specific places the assistant suggested for this trip in the conversation, leaving out any they turned down. Nothing that was not mentioned.
Answer with one JSON object and nothing else: {"places": [{"city": string, "date": string, "name": string, "kind": string, "note": string}]}.
- "city": the city of THAT trip the place belongs to, spelled exactly as in the trip above.
- "date": YYYY-MM-DD, the day it was proposed for, which must be a day they are in that city. "" if no day was agreed.
- "name": the place's own name. "kind": one of ${KINDS.join(', ')}. "note": one short practical line, or "".`
  const asked = [...turns(history), { role: 'user', parts: [{ text: 'Write out the places to add now, as JSON.' }] }]
  const { text } = await call('chat', system, asked, ADD_SCHEMA, 0.3)
  const list = unwrap(text)?.places
  const places: AiAddition[] = (Array.isArray(list) ? (list as Record<string, unknown>[]) : [])
    .filter((p) => str(p?.name))
    .slice(0, 12)
    .map((p) => ({ city: str(p.city), date: /^\d{4}-\d{2}-\d{2}$/.test(str(p.date)) ? str(p.date) : '', name: str(p.name).slice(0, 60), kind: KINDS.includes(p.kind as SpotKind) ? (p.kind as SpotKind) : 'sight', note: str(p.note).slice(0, 200) }))
  if (!places.length) throw new AiError('Gemini did not send back any places I could read. Say “yes, add it” again to retry.')
  return places
}

/** What pressing "Finalize" should do with the conversation so far. */
export interface Verdict {
  action: 'add_to_trip' | 'new_trip' | 'not_ready'
  trip: string // the existing trip's code for add_to_trip
  reply: string // for not_ready: what is still missing, in one sentence
}

/**
 * "Finalize" does not wait for the assistant to ask. This reads the conversation and says what
 * it has settled: places for a trip they already have, a new trip, or not enough yet.
 */
export async function decideFinal(history: AiTurn[], ctx: AiContext): Promise<Verdict> {
  const system = `You read a trip-planning conversation from a couple's private travel website and decide what it has settled, as JSON. They have pressed "Finalize".

${about(ctx)}

Answer with one JSON object and nothing else: {"action": string, "trip": string, "reply": string}.
- "action" is "add_to_trip" when the conversation is about things to do on days that fall inside one of their already planned trips, and at least one specific place was suggested; set "trip" to that trip's code, for example "T1".
- "action" is "new_trip" when a new trip was discussed with at least a destination and a rough length or dates; "trip" is "".
- "action" is "not_ready" when there is not enough to add anything yet; "reply" then says in one friendly sentence what is still missing. Otherwise "reply" is "".`
  const asked = [...turns(history), { role: 'user', parts: [{ text: 'Finalize: decide now, as JSON.' }] }]
  const { text } = await call('chat', system, asked, { type: 'OBJECT', properties: { action: { type: 'STRING', enum: ['add_to_trip', 'new_trip', 'not_ready'] }, trip: { type: 'STRING' }, reply: { type: 'STRING' } }, required: ['action', 'trip', 'reply'] }, 0.2)
  const data = unwrap(text)
  const action = str(data?.action)
  return { action: action === 'add_to_trip' || action === 'new_trip' ? action : 'not_ready', trip: str(data?.trip).replace(/[^A-Za-z0-9]/g, '').toUpperCase(), reply: str(data?.reply) }
}

/** A web source Gemini leaned on for a searched answer. */
export interface AiSource {
  title: string
  url: string
}

/**
 * Asks Gemini a question it answers by searching Google ("grounding"), for things that change by
 * the day and are in no free database: what is on in a town today.
 *
 * Which models may search depends on the key. On the free tier only the 2.5 Flash models can
 * (a few hundred searches a day); a paid key can on the newer ones. So the likely models are
 * tried in that order and the one that works is remembered. Replies are plain text, because a
 * searched answer cannot also be forced into JSON on every model.
 */
export async function searchedAnswer(prompt: string): Promise<{ text: string; sources: AiSource[]; supports: { text: string; source: number }[]; suggestions: string; model: string }> {
  const key = getAiKey()
  if (!key) throw new AiError('No Gemini API key yet. Add one in Settings.')
  const saved = read(`${MODEL}:search`)
  let models = saved ? [saved] : []
  if (!models.length) {
    const all = await listModels(key)
    const old = all.filter((m) => m.startsWith('gemini-2.5-')).sort((a, b) => Number(b.includes('lite')) - Number(a.includes('lite')))
    const rest = all.filter((m) => !m.startsWith('gemini-2.5-'))
    models = [...old, ...rest.filter((m) => m.includes('lite')), ...rest.filter((m) => !m.includes('lite'))].slice(0, 4)
  }
  if (!models.length) throw new AiError('This key has no Gemini text model available.')
  let last = ''
  let spent = false // some model said its allowance is used up, as opposed to having none
  for (const model of models) {
    const stop = new AbortController()
    const timer = window.setTimeout(() => stop.abort(), 60000)
    let res: Response
    try {
      res = await fetch(`${BASE}/models/${model}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.2 } }), signal: stop.signal })
    } catch (e) {
      if (stop.signal.aborted) throw new AiError('The search took too long. Try again in a moment.')
      throw e
    } finally {
      window.clearTimeout(timer)
    }
    if (res.ok) {
      const data = await res.json()
      const cand = data?.candidates?.[0]
      const text = (cand?.content?.parts ?? []).filter((p: { thought?: boolean }) => !p.thought).map((p: { text?: string }) => p.text ?? '').join('')
      if (!text) throw new AiError('Gemini sent back an empty answer. Try again.')
      const meta = cand?.groundingMetadata ?? {}
      const sources: AiSource[] = ((meta.groundingChunks ?? []) as { web?: { uri?: string; title?: string } }[]).map((c) => ({ title: str(c.web?.title) || 'Source', url: str(c.web?.uri) }))
      const supports = ((meta.groundingSupports ?? []) as { segment?: { text?: string }; groundingChunkIndices?: number[] }[]).filter((g) => g.segment?.text && g.groundingChunkIndices?.length).map((g) => ({ text: g.segment!.text!, source: g.groundingChunkIndices![0] }))
      write(`${MODEL}:search`, model)
      return { text, sources, supports, suggestions: str(meta.searchEntryPoint?.renderedContent), model }
    }
    const detail = await res.text().catch(() => '')
    last = explain(res.status, detail)
    if (res.status === 429 && !/limit:\s*0\b/i.test(detail)) spent = true
    if (res.status === 402 || (res.status === 400 && /API key/i.test(last))) throw new AiError(last) // the key or its project, not the model
  }
  if (saved) {
    write(`${MODEL}:search`, '')
    return searchedAnswer(prompt)
  }
  throw new NoSearch(spent ? `Today’s Google Search allowance for this key is used up. ${last}` : `Google Search is not available with this key (tried ${models.join(', ')}). ${last}`, !spent)
}

/** One plain question to the fast model, answered as JSON. For small jobs outside the planning chat. */
export async function askJson(system: string, prompt: string, schema: unknown): Promise<Record<string, unknown> | null> {
  const { text } = await call('chat', system, [{ role: 'user', parts: [{ text: prompt }] }], schema, 0.4)
  return unwrap(text)
}

/** A photo made small enough to send: longest side 1,600 px, as a JPEG, in base64. */
async function shrink(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]
}

/**
 * Reads the writing off a photo of a journal page (handwritten or printed) and returns it as
 * plain text, for the journal. The photo goes to Gemini with the assistant's key; it is not kept.
 * Words it cannot make out come back as [?], so the text should be read through before saving.
 */
export async function readWrittenPage(file: Blob): Promise<string> {
  const key = getAiKey()
  if (!key) throw new AiError('Reading a written page needs the Gemini key. Add one in Settings.')
  let data: string
  try {
    data = await shrink(file)
  } catch {
    throw new AiError('That file could not be opened as a picture. Use a JPEG or PNG photo of the page.')
  }
  const saved = read(`${MODEL}:read`)
  const models = saved ? [saved] : forJob(await listModels(key), 'build') // the stronger model reads handwriting better
  const prompt = `This is a photo of a page from a travel journal. Copy out the writing on it exactly as written, as plain text.
- Keep the writer's own words, spelling and language. Do not correct, summarise, translate or add anything.
- Keep the paragraphs: put a blank line between them. Join lines that were only broken by the edge of the page.
- If the page has a date or a heading at the top, put it on the first line.
- Write [?] in place of a word you cannot read.
- Ignore doodles, page numbers and anything that is not writing.
Answer with the text only. If there is no writing on the page, answer exactly: NOTHING`
  let last = ''
  for (const model of models) {
    const stop = new AbortController()
    const timer = window.setTimeout(() => stop.abort(), 60000)
    let res: Response
    try {
      res = await fetch(`${BASE}/models/${model}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'image/jpeg', data } }, { text: prompt }] }], generationConfig: { temperature: 0 } }), signal: stop.signal })
    } catch (e) {
      if (stop.signal.aborted) throw new AiError('Reading the page took too long. Try again in a moment.')
      throw e
    } finally {
      window.clearTimeout(timer)
    }
    if (res.ok) {
      const body = await res.json()
      const text = ((body?.candidates?.[0]?.content?.parts ?? []) as { text?: string; thought?: boolean }[]).filter((p) => !p.thought).map((p) => p.text ?? '').join('').trim()
      write(`${MODEL}:read`, model)
      if (!text || /^NOTHING\.?$/i.test(text)) throw new AiError('No writing could be found on that picture.')
      return text
    }
    last = explain(res.status, await res.text().catch(() => ''))
    if (res.status === 402 || (res.status === 400 && /API key/i.test(last))) throw new AiError(last)
  }
  if (saved) {
    write(`${MODEL}:read`, '')
    return readWrittenPage(file)
  }
  throw new AiError(last || 'Gemini could not be reached.')
}
