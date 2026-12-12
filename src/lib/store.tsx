import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { getAiKey, getAiPrefs, setAiKey, setAiPrefs } from './ai'
import { getEventsKey, getSearchKey, setEventsKey, setSearchKey } from './around'
import { demoJournal } from './demoData'
import { isEntry, keepLocalJournal, localJournal, type JournalEntry } from './journal'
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

export interface ToastAction {
  label: string
  run: () => void
}

interface Store extends AllData {
  mode: Backend['mode']
  status: Status
  error: string
  user: SessionUser | null
  toast: string
  /** A button offered with the message, e.g. "Add to calendar" after adding a flight. */
  toastAction: ToastAction | null
  say(message: string, action?: ToastAction): void
  dismissToast(): void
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
  /**
   * The planning assistant's key and your three travel preferences. `shared` says where they
   * live: 'yes' in the database for both of you, 'no-table' when the database has no place for
   * them yet, 'local' in demo mode. Either way this browser keeps a copy.
   */
  ai: AiShared
  saveAiKey(key: string): Promise<void>
  saveAiPrefs(prefs: string[]): Promise<void>
  saveEventsKey(key: string): Promise<void>
  saveSearchKey(key: string): Promise<void>
  /** The journal's entries, for every trip. Shared between the two of you where the database allows. */
  journal: JournalEntry[]
  saveJournal(entry: JournalEntry): Promise<void>
  deleteJournal(id: string): Promise<void>
  /** Reads the shared values again (keys, preferences, journal), to pick up what the other person changed. */
  refreshShared(): Promise<void>
}

export interface AiShared {
  key: string
  /** The Ticketmaster key behind "Around you today" on the dashboard. */
  eventsKey: string
  /** The Tavily key: a free web search used for "Special today" when Gemini itself may not search. */
  searchKey: string
  prefs: string[]
  shared: 'yes' | 'no-table' | 'local'
}

const Ctx = createContext<Store | null>(null)

const EMPTY: AllData = { settings: DEFAULT_SETTINGS, moments: [], media: [], chapters: [] }

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AllData>(EMPTY)
  const [status, setStatus] = useState<Status>('loading')
  const [error, setError] = useState('')
  const [user, setUser] = useState<SessionUser | null>(null)
  const [toast, setToast] = useState('')
  const [toastAction, setToastAction] = useState<ToastAction | null>(null)
  const toastTimer = useRef<number>(0)
  const [sync, setSync] = useState<'live' | 'off'>('off')
  const latest = useRef(data) // what is on screen now, for comparing with a background refresh
  latest.current = data
  const lastWrite = useRef(0) // when this browser last saved something, to tell our own echoes from the other person's changes

  const [ai, setAi] = useState<AiShared>(() => ({ key: getAiKey(), eventsKey: getEventsKey(), searchKey: getSearchKey(), prefs: getAiPrefs(), shared: 'local' }))

  const [journal, setJournal] = useState<JournalEntry[]>(() => {
    const kept = localJournal()
    return kept.length || backend.mode !== 'demo' ? kept : demoJournal()
  })

  // Bring the shared key and preferences in line with the database. What is saved there wins;
  // if nothing was ever saved there, whatever this browser already has is put there for both.
  const syncShared = useCallback(async () => {
    if (!backend.loadShared) return
    let got: Record<string, unknown> | null
    try {
      got = await backend.loadShared()
    } catch {
      return // a passing network problem: keep what this browser has
    }
    if (!got) return setAi((a) => ({ ...a, shared: 'no-table' }))
    let key = getAiKey()
    let prefs = getAiPrefs()
    if ('ai_key' in got) {
      const theirs = typeof got.ai_key === 'string' ? got.ai_key : ''
      if (theirs !== key) setAiKey((key = theirs))
    } else if (key) {
      await backend.saveShared?.('ai_key', key).catch(() => {})
    }
    let eventsKey = getEventsKey()
    if ('tm_key' in got) {
      const theirs = typeof got.tm_key === 'string' ? got.tm_key : ''
      if (theirs !== eventsKey) setEventsKey((eventsKey = theirs))
    } else if (eventsKey) {
      await backend.saveShared?.('tm_key', eventsKey).catch(() => {})
    }
    let searchKey = getSearchKey()
    if ('search_key' in got) {
      const theirs = typeof got.search_key === 'string' ? got.search_key : ''
      if (theirs !== searchKey) setSearchKey((searchKey = theirs))
    } else if (searchKey) {
      await backend.saveShared?.('search_key', searchKey).catch(() => {})
    }
    if ('ai_prefs' in got) {
      const list = Array.isArray(got.ai_prefs) ? got.ai_prefs : []
      const theirs = prefs.map((_, i) => (typeof list[i] === 'string' ? (list[i] as string) : ''))
      if (theirs.join('\n') !== prefs.join('\n')) setAiPrefs((prefs = theirs))
    } else if (prefs.some((p) => p.trim())) {
      await backend.saveShared?.('ai_prefs', prefs).catch(() => {})
    }
    // Journal entries: one row each, named "journal:<id>". A row holding nothing marks a deleted entry.
    const theirs: JournalEntry[] = []
    for (const [name, value] of Object.entries(got)) if (name.startsWith('journal:') && isEntry(value)) theirs.push(value)
    for (const mine of localJournal()) {
      // Written before the database had a place for it: put it there now, unless it was deleted meanwhile.
      if (!(`journal:${mine.id}` in got)) {
        theirs.push(mine)
        await backend.saveShared?.(`journal:${mine.id}`, mine).catch(() => {})
      }
    }
    keepLocalJournal(theirs)
    setJournal((now) => (JSON.stringify(now) === JSON.stringify(theirs) ? now : theirs))
    setAi((a) => (a.shared === 'yes' && a.key === key && a.eventsKey === eventsKey && a.searchKey === searchKey && a.prefs.join('\n') === prefs.join('\n') ? a : { key, eventsKey, searchKey, prefs, shared: 'yes' }))
  }, [])

  const say = useCallback((message: string, action?: ToastAction) => {
    setToast(message)
    setToastAction(action ?? null)
    window.clearTimeout(toastTimer.current)
    // A message that offers something stays long enough to be read and tapped.
    toastTimer.current = window.setTimeout(() => setToast(''), action ? 9000 : 3200)
  }, [])
  const dismissToast = useCallback(() => {
    window.clearTimeout(toastTimer.current)
    setToast('')
  }, [])

  const load = useCallback(async () => {
    try {
      const all = await backend.loadAll()
      all.moments.sort((a, b) => a.start_date.localeCompare(b.start_date))
      setData(all)
      setStatus('ready')
      syncShared()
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
      syncShared()
    } catch {
      // A failed background refresh is not worth interrupting anyone for; the next one will catch up.
    }
  }, [say, syncShared])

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
      toastAction,
      dismissToast,
      say,
      reload: load,
      sync,
      ai,
      async saveAiKey(key) {
        const value = key.trim()
        if (ai.shared === 'yes') await backend.saveShared?.('ai_key', value)
        setAiKey(value)
        setAi((a) => ({ ...a, key: value }))
      },
      async saveEventsKey(key) {
        const value = key.trim()
        if (ai.shared === 'yes') await backend.saveShared?.('tm_key', value)
        setEventsKey(value)
        setAi((a) => ({ ...a, eventsKey: value }))
      },
      async saveSearchKey(key) {
        const value = key.trim()
        if (ai.shared === 'yes') await backend.saveShared?.('search_key', value)
        setSearchKey(value)
        setAi((a) => ({ ...a, searchKey: value }))
      },
      journal,
      refreshShared: () => syncShared().catch(() => {}),
      async saveJournal(entry) {
        if (ai.shared === 'yes') await backend.saveShared?.(`journal:${entry.id}`, entry)
        setJournal((now) => {
          const next = [...now.filter((e) => e.id !== entry.id), entry]
          keepLocalJournal(next)
          return next
        })
      },
      async deleteJournal(id) {
        if (ai.shared === 'yes') await backend.saveShared?.(`journal:${id}`, null)
        setJournal((now) => {
          const next = now.filter((e) => e.id !== id)
          keepLocalJournal(next)
          return next
        })
      },
      async saveAiPrefs(prefs) {
        const value = prefs.map((p) => p.trim().slice(0, 140))
        setAiPrefs(value)
        setAi((a) => ({ ...a, prefs: value }))
        if (ai.shared === 'yes') await backend.saveShared?.('ai_prefs', value)
      },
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
  }, [data, status, error, user, toast, toastAction, dismissToast, say, load, sync, ai, journal, syncShared])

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
