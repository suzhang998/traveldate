import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AllData, Backend, Chapter, Media, Moment, SessionUser, Settings, UploadTarget } from './types'
import { DEFAULT_SETTINGS } from './types'
import { createDemoBackend } from './demoBackend'
import { createSupabaseBackend } from './supabaseBackend'
import { isMediaFile } from './mediaFile'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined

// With both values set the site talks to Supabase; without them it runs on sample content.
const backend: Backend = url && key ? createSupabaseBackend(url, key) : createDemoBackend()

type Status = 'loading' | 'signed-out' | 'ready' | 'error'

export interface UploadProgress {
  done: number
  total: number
  name: string
}

interface Store extends AllData {
  mode: Backend['mode']
  status: Status
  error: string
  user: SessionUser | null
  toast: string
  say(message: string): void
  signIn(email: string, password: string): Promise<void>
  signOut(): Promise<void>
  reload(): Promise<void>
  /** 'live' while changes from the other person arrive by themselves; 'off' in demo mode or when the link is down. */
  sync: 'live' | 'off'
  saveSettings(s: Settings): Promise<void>
  saveMoment(m: Moment): Promise<void>
  deleteMoment(id: string): Promise<void>
  upload(files: File[], target: UploadTarget, onProgress?: (p: UploadProgress) => void): Promise<{ added: Media[]; errors: string[] }>
  updateMedia(id: string, patch: Partial<Pick<Media, 'caption' | 'taken_on'>>): Promise<void>
  deleteMedia(m: Media): Promise<void>
  saveChapter(c: Chapter): Promise<void>
  deleteChapter(id: string): Promise<void>
}

const Ctx = createContext<Store | null>(null)

const EMPTY: AllData = { settings: DEFAULT_SETTINGS, moments: [], media: [], chapters: [] }

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AllData>(EMPTY)
  const [status, setStatus] = useState<Status>('loading')
  const [error, setError] = useState('')
  const [user, setUser] = useState<SessionUser | null>(null)
  const [toast, setToast] = useState('')
  const toastTimer = useRef<number>(0)
  const [sync, setSync] = useState<'live' | 'off'>('off')
  const latest = useRef(data) // what is on screen now, for comparing with a background refresh
  latest.current = data
  const lastWrite = useRef(0) // when this browser last saved something, to tell our own echoes from the other person's changes

  const say = useCallback((message: string) => {
    setToast(message)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 3200)
  }, [])

  const load = useCallback(async () => {
    try {
      const all = await backend.loadAll()
      all.moments.sort((a, b) => a.start_date.localeCompare(b.start_date))
      setData(all)
      setStatus('ready')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setStatus('error')
    }
  }, [])

  // Fetch everything again without a loading screen. Photos already on screen keep their
  // signed links, so nothing flickers when the other person adds something.
  const refresh = useCallback(async (announce: boolean) => {
    try {
      const all = await backend.loadAll()
      all.moments.sort((a, b) => a.start_date.localeCompare(b.start_date))
      const old = latest.current
      const before = new Map(old.media.map((m) => [m.id, m]))
      const media = all.media.map((m) => {
        const had = before.get(m.id)
        return had && had.path === m.path ? { ...m, url: had.url, thumb_url: had.thumb_url } : m
      })
      const strip = (d: AllData) => JSON.stringify({ ...d, media: d.media.map((m) => ({ ...m, url: '', thumb_url: '' })) })
      const changed = strip(old) !== strip({ ...all, media })
      if (changed) setData({ ...all, media })
      if (changed && announce) say('Updated with new changes')
    } catch {
      // A failed background refresh is not worth interrupting anyone for; the next one will catch up.
    }
  }, [say])

  // Live sync, plus a catch-up whenever the tab comes back after a while (phones drop the live link in the background).
  const signedIn = status === 'ready'
  useEffect(() => {
    if (!signedIn) return
    let timer = 0
    let hiddenAt = 0
    const soon = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => refresh(Date.now() - lastWrite.current > 4000), 700)
    }
    const off = backend.subscribe?.(soon, (live) => setSync(live ? 'live' : 'off'))
    const onVisible = () => {
      if (document.hidden) hiddenAt = Date.now()
      else if (backend.mode !== 'demo' && hiddenAt && Date.now() - hiddenAt > 30000) soon()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      off?.()
      setSync('off')
    }
  }, [signedIn, refresh])

  useEffect(() => {
    let live = true
    backend.getUser().then((u) => {
      if (!live) return
      setUser(u)
      if (u) load()
      else setStatus('signed-out')
    })
    const off = backend.onAuthChange((u) => {
      setUser((prev) => {
        if (!u) {
          setData(EMPTY)
          setStatus('signed-out')
        } else if (!prev) {
          setStatus('loading')
          load()
        }
        return u
      })
    })
    return () => {
      live = false
      off()
    }
  }, [load])

  const store = useMemo<Store>(() => {
    const sortMoments = (list: Moment[]) => [...list].sort((a, b) => a.start_date.localeCompare(b.start_date))
    return {
      ...data,
      mode: backend.mode,
      status,
      error,
      user,
      toast,
      say,
      reload: load,
      sync,
      async signIn(email, password) {
        await backend.signIn(email, password)
      },
      async signOut() {
        await backend.signOut()
        if (backend.mode === 'demo') say('Demo mode has no accounts to sign out of')
      },
      async saveSettings(s) {
        lastWrite.current = Date.now()
        await backend.saveSettings(s)
        setData((d) => ({ ...d, settings: s }))
      },
      async saveMoment(m) {
        lastWrite.current = Date.now()
        await backend.saveMoment(m)
        setData((d) => ({ ...d, moments: sortMoments([...d.moments.filter((x) => x.id !== m.id), m]) }))
      },
      async deleteMoment(id) {
        lastWrite.current = Date.now()
        await backend.deleteMoment(id)
        setData((d) => ({ ...d, moments: d.moments.filter((x) => x.id !== id), media: d.media.filter((x) => x.moment_id !== id) }))
      },
      async upload(files, target, onProgress) {
        const usable = files.filter(isMediaFile)
        const added: Media[] = []
        const errors: string[] = files.length > usable.length ? [`${files.length - usable.length} file(s) skipped: only photos and videos can be added.`] : []
        for (let i = 0; i < usable.length; i++) {
          onProgress?.({ done: i, total: usable.length, name: usable[i].name })
          try {
            const m = await backend.uploadMedia(usable[i], target)
            lastWrite.current = Date.now()
            added.push(m)
            setData((d) => ({ ...d, media: [...d.media, m] }))
          } catch (e) {
            errors.push(e instanceof Error ? e.message : String(e))
          }
        }
        onProgress?.({ done: usable.length, total: usable.length, name: '' })
        return { added, errors }
      },
      async updateMedia(id, patch) {
        lastWrite.current = Date.now()
        await backend.updateMedia(id, patch)
        setData((d) => ({ ...d, media: d.media.map((x) => (x.id === id ? { ...x, ...patch } : x)) }))
      },
      async deleteMedia(m) {
        lastWrite.current = Date.now()
        await backend.deleteMedia(m)
        setData((d) => ({
          ...d,
          media: d.media.filter((x) => x.id !== m.id),
          moments: d.moments.map((x) => (x.cover_id === m.id ? { ...x, cover_id: null } : x)),
        }))
      },
      async saveChapter(c) {
        lastWrite.current = Date.now()
        await backend.saveChapter(c)
        setData((d) => ({ ...d, chapters: [...d.chapters.filter((x) => x.id !== c.id), c].sort((a, b) => a.position - b.position) }))
      },
      async deleteChapter(id) {
        lastWrite.current = Date.now()
        await backend.deleteChapter(id)
        setData((d) => ({ ...d, chapters: d.chapters.filter((x) => x.id !== id), media: d.media.filter((x) => x.chapter_id !== id) }))
      },
    }
  }, [data, status, error, user, toast, say, load, sync])

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

export function useStore(): Store {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore must be used inside StoreProvider')
  return s
}

/** The picture that represents a moment: its chosen cover, else its first photo. */
export function coverOf(moment: Moment, media: Media[]): Media | null {
  const own = media.filter((x) => x.moment_id === moment.id)
  return own.find((x) => x.id === moment.cover_id) ?? own.find((x) => x.kind === 'photo') ?? own[0] ?? null
}
