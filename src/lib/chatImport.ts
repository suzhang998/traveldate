import type { Msg } from './types'

function whoIs(speaker: string, nameA: string, nameB: string): 'a' | 'b' | null {
  const s = speaker.trim().toLowerCase()
  const a = nameA.trim().toLowerCase()
  const b = nameB.trim().toLowerCase()
  if (!s) return null
  if (a && (s === a || s.startsWith(a) || a.startsWith(s))) return 'a'
  if (b && (s === b || s.startsWith(b) || b.startsWith(s))) return 'b'
  return null
}

/**
 * Turns pasted text into messages. Each message starts with a name and a colon:
 *   Saura: hey
 *   Sabrina: hi you
 * Lines without a name continue the message above them.
 */
export function parsePasted(text: string, nameA: string, nameB: string): Msg[] {
  const out: Msg[] = []
  const unknown: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const m = line.match(/^([^:]{1,40}):\s+(.*)$/) ?? line.match(/^([^:]{1,40}):(.*)$/)
    if (m && m[2].trim()) {
      let from = whoIs(m[1], nameA, nameB)
      if (!from) {
        // Unrecognised names: first speaker seen becomes the first person, second the other.
        const key = m[1].trim().toLowerCase()
        if (!unknown.includes(key)) unknown.push(key)
        if (unknown.length <= 2) from = unknown.indexOf(key) === 0 ? 'a' : 'b'
      }
      if (from) {
        out.push({ from, text: m[2].trim() })
        continue
      }
    }
    if (out.length) out[out.length - 1].text += '\n' + line
    else out.push({ from: 'a', text: line })
  }
  return out
}

/** Instagram's export stores text as UTF-8 bytes written out as Latin-1. Put it back. */
function fixMojibake(s: string): string {
  try {
    const bytes = Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff)
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return s
  }
}

/**
 * Reads a message_1.json file from an Instagram (or Messenger) data export:
 * { participants: [{name}], messages: [{sender_name, timestamp_ms, content}] } with newest first.
 */
export function parseInstagram(jsonText: string, nameA: string, nameB: string): Msg[] {
  let json: any
  try {
    json = JSON.parse(jsonText)
  } catch {
    throw new Error('That file isn’t valid JSON. Pick the message_1.json file from the export.')
  }
  const list: any[] = Array.isArray(json?.messages) ? json.messages : []
  if (!list.length) throw new Error('No messages found in that file. Pick the message_1.json file from the export.')
  const speakers: string[] = []
  const rows = list
    .filter((m) => typeof m?.content === 'string' && m.content.trim())
    .sort((x, y) => (x.timestamp_ms ?? 0) - (y.timestamp_ms ?? 0))
  const out: Msg[] = []
  for (const m of rows) {
    const sender = fixMojibake(String(m.sender_name ?? ''))
    let from = whoIs(sender, nameA, nameB)
    if (!from) {
      if (!speakers.includes(sender)) speakers.push(sender)
      from = speakers.indexOf(sender) === 0 ? 'a' : 'b'
    }
    out.push({ from, text: fixMojibake(m.content), at: m.timestamp_ms ? new Date(m.timestamp_ms).toISOString() : undefined })
  }
  return out
}
