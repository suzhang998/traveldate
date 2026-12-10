import { useEffect, useState } from 'react'

/** A tiny hash router: #/moments/abc -> ['moments', 'abc']. Works on any static host. */

// The one-file demo preview is shown inside other pages, so it keeps its route in memory only.
const MEMORY_ONLY = import.meta.env.MODE === 'singlefile'

function read(): string[] {
  if (MEMORY_ONLY) return []
  try {
    return window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  } catch {
    return []
  }
}

let current: string[] = read()
const listeners = new Set<() => void>()

export function go(path: string): void {
  const clean = path.replace(/^\/+/, '')
  current = clean.split('/').filter(Boolean)
  if (!MEMORY_ONLY) {
    try {
      window.location.hash = '/' + clean
    } catch {
      /* keep the in-memory route */
    }
  }
  listeners.forEach((fn) => fn())
  window.scrollTo(0, 0)
}

export function useRoute(): string[] {
  const [route, setRoute] = useState<string[]>(current)
  useEffect(() => {
    const sync = () => setRoute(current)
    const onHash = () => {
      current = read()
      sync()
    }
    if (!MEMORY_ONLY) window.addEventListener('hashchange', onHash)
    listeners.add(sync)
    return () => {
      window.removeEventListener('hashchange', onHash)
      listeners.delete(sync)
    }
  }, [])
  return route
}

export const href = (path: string) => '#/' + path.replace(/^\/+/, '')
