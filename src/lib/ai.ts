import type { Mode, SpotKind } from './types'

/**
 * The planning assistant: Google's Gemini API, called straight from the browser.
 *
 * The API key is typed into Settings and kept in this browser only. It is deliberately NOT read
 * from the site's build settings: anything built into the page is public, and Google blocks
 * Gemini keys it finds published. What is sent to Google is what you type in the chat and the
 * plan currently in the Planner, nothing else from the site.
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
  write(MODEL, '')
}
export const getAiModel = () => read(MODEL)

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

const explain = (status: number, body: string): string => {
  if (status === 400 && /API key not valid|API_KEY_INVALID/i.test(body)) return 'Google did not accept that API key. Check it in Settings.'
  if (status === 403) return 'Google refused the request (403). The key may be blocked or restricted, or the Gemini API is not enabled for it.'
  if (status === 429) return 'The free allowance for this key is used up for now. Wait a minute and try again; the daily limit resets overnight.'
  if (status >= 500) return 'Gemini is having trouble right now. Try again in a moment.'
  return `Gemini answered with error ${status}.`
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

const KINDS: SpotKind[] = ['sight', 'food', 'nature', 'culture', 'night', 'other']
const MODES: Mode[] = ['train', 'bus', 'car', 'ferry', 'metro', 'flight', 'other']

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    reply: { type: 'STRING' },
    plan: {
      type: 'OBJECT',
      nullable: true,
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
    },
  },
  required: ['reply', 'plan'],
}

const rules = (facts: string) => `You are the trip-planning assistant inside a couple's private travel website. You help them plan a trip by chatting, and you fill in the site's planner for them.

${facts}

Always answer with one JSON object and nothing else: {"reply": string, "plan": object or null}.
- "reply" is what you say to them: short, warm, plain text, no markdown. Say what you planned or changed and ask one question if something important is missing (dates, how many days, where from).
- "plan" is the WHOLE plan as it should now stand in the planner, or null if you are only answering a question and nothing should change. When they ask for a change, return the full updated plan, not just the difference.
- plan.title: a short name for the trip. plan.start_date: YYYY-MM-DD if they gave or implied a date, otherwise "".
- plan.cities: the cities where they sleep, in travel order. Use the city's common English name and its country. "nights" is how many nights they sleep there (the last city too). "arrive_by" is how they get there from the previous city: one of ${MODES.join(', ')}; use "flight" for the first city if they fly in. "stay" is a specific hotel suggestion only if they asked for one, otherwise "".
- plan.cities[].places: real, specific places to visit, eat or do, 2 to 4 per full day, grouped sensibly by area. "kind" is one of ${KINDS.join(', ')}. "day" is the day of the stay in that city (1 = the day they arrive, up to nights + 1), or 0 for no particular day. A day trip to somewhere nearby is a place, not a new city. "note" is one short practical line (why go, when, book ahead), or "".
- Only suggest real places you are confident exist. Do not invent opening hours, prices or bookings.`

function parse(text: string): { reply: string; plan: AiPlan | null } {
  const raw = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
  let data: { reply?: unknown; plan?: unknown }
  try {
    data = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1))
  } catch {
    return { reply: text.trim(), plan: null } // it answered in plain words; show them as they are
  }
  const p = data.plan as { title?: unknown; start_date?: unknown; cities?: unknown } | null | undefined
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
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
  return {
    reply: str(data.reply) || (cities.length ? 'Here is a plan.' : 'I did not get an answer I could use. Try asking again.'),
    plan: cities.length ? { title: str(p?.title), start_date: /^\d{4}-\d{2}-\d{2}$/.test(str(p?.start_date)) ? str(p?.start_date) : '', cities } : null,
  }
}

/**
 * One turn of the planning chat. `history` is the conversation so far, ending with the newest
 * user message; `facts` is today's date, home city and the like; `current` is the plan now in
 * the planner, so "make it two nights in Porto" has something to change.
 */
export async function askPlanner(history: AiTurn[], facts: string, current: AiPlan | null): Promise<{ reply: string; plan: AiPlan | null; model: string }> {
  const key = getAiKey()
  if (!key) throw new AiError('No Gemini API key yet. Add one in Settings.')
  const saved = getAiModel()
  const models = saved ? [saved] : (await listModels(key)).slice(0, 3)
  if (!models.length) throw new AiError('This key has no Gemini text model available.')

  const contents = history.map((t, i) => ({
    role: t.role,
    parts: [{ text: t.text }, ...(i === history.length - 1 ? [{ text: `PLAN CURRENTLY IN THE PLANNER: ${current ? JSON.stringify(current) : 'empty'}` }] : [])],
  }))
  const body = (schema: boolean) => JSON.stringify({ systemInstruction: { parts: [{ text: rules(facts) }] }, contents, generationConfig: { responseMimeType: 'application/json', ...(schema ? { responseSchema: SCHEMA } : {}), temperature: 0.6 } })

  let last = ''
  for (const model of models) {
    for (const schema of [true, false]) {
      const res = await fetch(`${BASE}/models/${model}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: body(schema) })
      if (res.ok) {
        const data = await res.json()
        const text = (data?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('')
        if (!text) throw new AiError(data?.promptFeedback?.blockReason ? 'Gemini declined to answer that.' : 'Gemini sent back an empty answer. Try again.')
        write(MODEL, model)
        return { ...parse(text), model }
      }
      const detail = await res.text().catch(() => '')
      last = explain(res.status, detail)
      // A 400 that is not about the key usually means this model dislikes the schema: try once without it.
      if (!(res.status === 400 && schema && !/API key/i.test(detail))) break
    }
  }
  // The remembered model has gone away or run out: forget it and try again with whatever the key offers now.
  if (saved) {
    write(MODEL, '')
    return askPlanner(history, facts, current)
  }
  throw new AiError(last || 'Gemini could not be reached.')
}
