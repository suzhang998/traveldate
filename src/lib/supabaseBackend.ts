import { createClient } from '@supabase/supabase-js'
import type { AllData, Backend, Chapter, Media, Moment, Settings } from './types'
import { DEFAULT_SETTINGS } from './types'
import { prepareFile } from './mediaFile'
import { normalizeMoment } from './cities'
import { nowIso, uid } from './util'

const BUCKET = 'media'
const SIGNED_URL_SECONDS = 60 * 60 * 24 // links to private files last a day, then the page re-signs them
const MAX_UPLOAD_MB = Number(import.meta.env.VITE_MAX_UPLOAD_MB || 50)

type MediaRow = Omit<Media, 'url' | 'thumb_url'>

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message)
}

export function createSupabaseBackend(url: string, key: string): Backend {
  const sb = createClient(url, key)

  async function sign(paths: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>()
    for (let i = 0; i < paths.length; i += 100) {
      const batch = paths.slice(i, i + 100)
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(batch, SIGNED_URL_SECONDS)
      fail(error)
      for (const row of data ?? []) if (row.path && row.signedUrl) out.set(row.path, row.signedUrl)
    }
    return out
  }

  async function withUrls(rows: MediaRow[]): Promise<Media[]> {
    const paths = rows.flatMap((r) => (r.thumb_path ? [r.path, r.thumb_path] : [r.path]))
    const urls = paths.length ? await sign(paths) : new Map<string, string>()
    return rows.map((r) => {
      const main = urls.get(r.path) ?? ''
      const thumb = r.thumb_path ? urls.get(r.thumb_path) ?? '' : ''
      return { ...r, url: main, thumb_url: thumb || (r.kind === 'photo' ? main : '') }
    })
  }

  return {
    mode: 'supabase',

    async getUser() {
      const { data } = await sb.auth.getSession()
      const email = data.session?.user.email
      return email ? { email } : null
    },

    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange((_event, session) => {
        cb(session?.user.email ? { email: session.user.email } : null)
      })
      return () => data.subscription.unsubscribe()
    },

    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password })
      if (!error) return
      if (error.message === 'Invalid login credentials') throw new Error('That email and password don’t match.')
      if (/fetch|network/i.test(error.message)) throw new Error('The sign-in service can’t be reached. Check your connection and try again.')
      throw new Error(error.message)
    },

    async signOut() {
      await sb.auth.signOut()
    },

    // Live sync: Supabase Realtime sends a note whenever a row in one of the four tables changes.
    // The same members-only rules apply, so only the two of you receive them.
    subscribe(onChange, onState) {
      const channel = sb
        .channel('shared-data')
        .on('postgres_changes', { event: '*', schema: 'public' }, (payload) => onChange(payload.table))
        .subscribe((state) => onState?.(state === 'SUBSCRIBED'))
      return () => {
        sb.removeChannel(channel)
      }
    },

    // Shared values (the assistant's key, travel preferences): one row each in `shared_config`,
    // readable and writable only by the two members. It is deliberately not part of live sync.
    async loadShared() {
      const { data, error } = await sb.from('shared_config').select('name, value')
      if (error) {
        // PGRST205 / 42P01: the table has not been created yet. Anything else is a passing problem.
        if (error.code === 'PGRST205' || error.code === '42P01' || /shared_config/.test(error.message)) return null
        throw new Error(error.message)
      }
      return Object.fromEntries(((data ?? []) as { name: string; value: unknown }[]).map((r) => [r.name, r.value]))
    },

    async saveShared(name, value) {
      const { error } = await sb.from('shared_config').upsert({ name, value, updated_at: new Date().toISOString() })
      fail(error)
    },

    async loadAll(): Promise<AllData> {
      const [settings, moments, media, chapters] = await Promise.all([
        sb.from('settings').select('*').eq('id', 1).maybeSingle(),
        sb.from('moments').select('*').order('start_date'),
        sb.from('media').select('*').order('taken_on', { nullsFirst: false }).order('created_at'),
        sb.from('chapters').select('*').order('position'),
      ])
      fail(settings.error)
      fail(moments.error)
      fail(media.error)
      fail(chapters.error)
      const s = settings.data as (Settings & { id?: number }) | null
      return {
        settings: s
          ? { name_a: s.name_a, name_b: s.name_b, together_since: s.together_since, special_dates: s.special_dates ?? [], home_place: s.home_place, home_lat: s.home_lat, home_lng: s.home_lng }
          : DEFAULT_SETTINGS,
        moments: ((moments.data ?? []) as Moment[]).map(normalizeMoment),
        media: await withUrls(((media.data ?? []) as MediaRow[]).map((r) => ({ ...r, bytes: Number(r.bytes ?? 0) }))),
        chapters: (chapters.data ?? []) as Chapter[],
      }
    },

    async saveSettings(s) {
      const { error } = await sb.from('settings').upsert({ id: 1, ...s })
      fail(error)
      return s
    },

    async saveMoment(m) {
      const { error } = await sb.from('moments').upsert(m)
      fail(error)
      return m
    },

    async deleteMoment(id) {
      // Files first, then the row (media rows go with it through ON DELETE CASCADE).
      const { data } = await sb.from('media').select('path, thumb_path').eq('moment_id', id)
      const paths = (data ?? []).flatMap((r: any) => [r.path, r.thumb_path].filter(Boolean))
      if (paths.length) await sb.storage.from(BUCKET).remove(paths)
      const { error } = await sb.from('moments').delete().eq('id', id)
      fail(error)
    },

    async uploadMedia(file, target) {
      if (file.size > MAX_UPLOAD_MB * 1024 * 1024 && file.type.startsWith('video/')) {
        throw new Error(`${file.name} is ${(file.size / 1048576).toFixed(0)} MB. The storage plan accepts up to ${MAX_UPLOAD_MB} MB per file, so trim or compress it first.`)
      }
      const p = await prepareFile(file)
      const id = uid()
      const folder = target.moment_id ? `moments/${target.moment_id}` : `chapters/${target.chapter_id ?? 'loose'}`
      const path = `${folder}/${id}.${p.ext}`
      const thumbPath = p.thumb ? `${folder}/${id}_thumb.jpg` : null

      const up = await sb.storage.from(BUCKET).upload(path, p.main, {
        contentType: p.kind === 'photo' ? 'image/jpeg' : file.type || 'video/mp4',
        cacheControl: '31536000',
      })
      fail(up.error)
      if (p.thumb && thumbPath) {
        const t = await sb.storage.from(BUCKET).upload(thumbPath, p.thumb, { contentType: 'image/jpeg', cacheControl: '31536000' })
        fail(t.error)
      }

      const row: MediaRow = {
        id,
        moment_id: target.moment_id ?? null,
        chapter_id: target.chapter_id ?? null,
        kind: p.kind,
        path,
        thumb_path: thumbPath,
        caption: '',
        taken_on: p.taken_on,
        width: p.width,
        height: p.height,
        bytes: p.main.size + (p.thumb?.size ?? 0),
        created_at: nowIso(),
      }
      const { error } = await sb.from('media').insert(row)
      if (error) {
        await sb.storage.from(BUCKET).remove(thumbPath ? [path, thumbPath] : [path])
        throw new Error(error.message)
      }
      return (await withUrls([row]))[0]
    },

    async updateMedia(id, patch) {
      const { error } = await sb.from('media').update(patch).eq('id', id)
      fail(error)
    },

    async deleteMedia(m) {
      const { error } = await sb.from('media').delete().eq('id', m.id)
      fail(error)
      await sb.storage.from(BUCKET).remove(m.thumb_path ? [m.path, m.thumb_path] : [m.path])
    },

    async saveChapter(c) {
      const { error } = await sb.from('chapters').upsert(c)
      fail(error)
      return c
    },

    async deleteChapter(id) {
      const { data } = await sb.from('media').select('path, thumb_path').eq('chapter_id', id)
      const paths = (data ?? []).flatMap((r: any) => [r.path, r.thumb_path].filter(Boolean))
      if (paths.length) await sb.storage.from(BUCKET).remove(paths)
      const { error } = await sb.from('chapters').delete().eq('id', id)
      fail(error)
    },
  }
}
