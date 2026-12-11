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
  if (status === 429) return 'The free allowance for this key is used up for now. Wait a minute and try again; the daily limit resets overnight.'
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
  const models = (await listModels(key)).slice(0, 3)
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

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    reply: { type: 'STRING' },
    suggestions: { type: 'ARRAY', items: { type: 'STRING' } },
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
  required: ['reply', 'suggestions', 'plan'],
}

const rules = (facts: string, prefs: string[]) => `You are the trip-planning assistant inside a couple's private travel website. You plan a trip with them by chatting, the way a friend who knows travel would: back and forth, a little at a time.

${facts}

${
  prefs.some((p) => p.trim())
    ? `THEIR TRAVEL PREFERENCES, in their own words. Treat these as given: plan around them without asking again, and let it show in what you choose (say so briefly, e.g. "since you like slow mornings...").\n${PREF_QUESTIONS.map((q, i) => (prefs[i]?.trim() ? `- ${q.label} ${prefs[i].trim()}` : '')).filter(Boolean).join('\n')}`
    : 'They have not filled in their travel preferences yet. Early in the chat, ask what they enjoy on a trip.'
}

HOW TO CHAT
- This is a conversation, not a report. Keep every reply to one to three short sentences of plain text, no markdown, no lists.
- Ask ONE question at a time and wait for the answer. Before you plan you need to know: where (or what kind of place), roughly when, and how many days. Ask about whatever is missing, one thing per message. If they say "you choose" or "surprise me", choose and move on.
- React to what they just said before asking the next thing. Be warm and specific, never generic.
- Once you know where, when and how long, propose the plan. Then ask what they would change, and when they ask for a change, make it and say what changed.

Always answer with one JSON object and nothing else: {"reply": string, "suggestions": string[], "plan": object or null}.
- "reply" is what you say to them, following HOW TO CHAT.
- "suggestions" is two to four short answers they might tap in reply to your message, each at most five words, written as they would say them (e.g. "Late May", "About a week", "You choose", "Looks good"). Fit them to the question you just asked.
- "plan" is null while you are still asking questions or only answering one. When you propose or change the plan, it is the WHOLE plan as it should now stand, not just the difference.
- plan.title: a short name for the trip. plan.start_date: YYYY-MM-DD if they gave or implied a date, otherwise "".
- plan.cities: the cities where they sleep, in travel order. Use the city's common English name and its country. "nights" is how many nights they sleep there (the last city too). "arrive_by" is how they get there from the previous city: one of ${MODES.join(', ')}; use "flight" for the first city if they fly in. "stay" is a specific hotel suggestion only if they asked for one, otherwise "".
- plan.cities[].places: real, specific places to visit, eat or do, 2 to 4 per full day, grouped sensibly by area and chosen to fit their preferences. "kind" is one of ${KINDS.join(', ')}. "day" is the day of the stay in that city (1 = the day they arrive, up to nights + 1), or 0 for no particular day. A day trip to somewhere nearby is a place, not a new city. "note" is one short practical line (why go, when, book ahead), or "".
- Only suggest real places you are confident exist. Do not invent opening hours, prices or bookings.`

function parse(text: string): { reply: string; suggestions: string[]; plan: AiPlan | null } {
  const raw = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
  let data: { reply?: unknown; suggestions?: unknown; plan?: unknown }
  try {
    data = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1))
  } catch {
    return { reply: text.trim(), suggestions: [], plan: null } // it answered in plain words; show them as they are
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
    suggestions: (Array.isArray(data.suggestions) ? data.suggestions : []).map(str).filter((t) => t && t.length <= 40).slice(0, 4),
    reply: str(data.reply) || (cities.length ? 'Here is a plan.' : 'I did not get an answer I could use. Try asking again.'),
    plan: cities.length ? { title: str(p?.title), start_date: /^\d{4}-\d{2}-\d{2}$/.test(str(p?.start_date)) ? str(p?.start_date) : '', cities } : null,
  }
}

/**
 * One turn of the planning chat. `history` is the conversation so far, ending with the newest
 * user message; `facts` is today's date, home city and the like; `prefs` are their three travel
 * preferences; `current` is the plan last proposed, so "make it two nights in Porto" has
 * something to change.
 */
export async function askPlanner(history: AiTurn[], facts: string, prefs: string[], current: AiPlan | null): Promise<{ reply: string; suggestions: string[]; plan: AiPlan | null; model: string }> {
  const key = getAiKey()
  if (!key) throw new AiError('No Gemini API key yet. Add one in Settings.')
  const saved = getAiModel()
  const models = saved ? [saved] : (await listModels(key)).slice(0, 3)
  if (!models.length) throw new AiError('This key has no Gemini text model available.')

  const contents = history.map((t, i) => ({
    role: t.role,
    parts: [{ text: t.text }, ...(i === history.length - 1 ? [{ text: `THE PLAN AS IT STANDS: ${current ? JSON.stringify(current) : 'none yet'}` }] : [])],
  }))
  const body = (schema: boolean) => JSON.stringify({ systemInstruction: { parts: [{ text: rules(facts, prefs) }] }, contents, generationConfig: { responseMimeType: 'application/json', ...(schema ? { responseSchema: SCHEMA } : {}), temperature: 0.7 } })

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
    return askPlanner(history, facts, prefs, current)
  }
  throw new AiError(last || 'Gemini could not be reached.')
}
