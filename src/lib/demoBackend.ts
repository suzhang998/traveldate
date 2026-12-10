import type { AllData, Backend, Chapter, Media, Moment, Settings } from './types'
import { demoData } from './demoData'
import { prepareFile } from './mediaFile'
import { nowIso, uid } from './util'

/** Keeps everything in memory. Reloading the page brings the sample content back. */
export function createDemoBackend(): Backend {
  const data: AllData = demoData()
  return {
    mode: 'demo',
    async getUser() {
      return { email: 'demo' }
    },
    onAuthChange() {
      return () => {}
    },
    async signIn() {},
    async signOut() {},
    async loadAll() {
      return structuredClone(data)
    },
    async saveSettings(s: Settings) {
      return s
    },
    async saveMoment(m: Moment) {
      return m
    },
    async deleteMoment() {},
    async uploadMedia(file, target) {
      const p = await prepareFile(file)
      const url = URL.createObjectURL(p.main)
      const m: Media = {
        id: uid(),
        moment_id: target.moment_id ?? null,
        chapter_id: target.chapter_id ?? null,
        kind: p.kind,
        path: 'demo/' + file.name,
        thumb_path: null,
        caption: '',
        taken_on: p.taken_on,
        width: p.width,
        height: p.height,
        bytes: p.main.size + (p.thumb?.size ?? 0),
        created_at: nowIso(),
        url,
        thumb_url: p.thumb ? URL.createObjectURL(p.thumb) : p.kind === 'photo' ? url : '',
      }
      return m
    },
    async updateMedia() {},
    async deleteMedia() {},
    async saveChapter(c: Chapter) {
      return c
    },
    async deleteChapter() {},
  }
}
