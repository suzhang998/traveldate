import { toDateStr } from './util'

export interface Prepared {
  kind: 'photo' | 'video'
  main: Blob
  thumb: Blob | null
  ext: string
  width: number
  height: number
  taken_on: string | null
}

const MAX_SIDE = 2000 // stored photo size; keeps a 1 GB bucket going a long way
const THUMB_SIDE = 640

function canvasBlob(source: CanvasImageSource, sw: number, sh: number, maxSide: number, quality: number): Promise<{ blob: Blob; w: number; h: number }> {
  const scale = Math.min(1, maxSide / Math.max(sw, sh))
  const w = Math.max(1, Math.round(sw * scale))
  const h = Math.max(1, Math.round(sh * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')!.drawImage(source, 0, 0, w, h)
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve({ blob: b, w, h }) : reject(new Error('Could not process this image'))), 'image/jpeg', quality),
  )
}

async function exifDate(file: File): Promise<string | null> {
  try {
    const exifr = await import('exifr')
    const tags = await exifr.parse(file, ['DateTimeOriginal', 'CreateDate'])
    const d: unknown = tags?.DateTimeOriginal ?? tags?.CreateDate
    if (d instanceof Date && !isNaN(d.getTime())) return toDateStr(d)
  } catch {
    /* no EXIF: fall through */
  }
  return null
}

async function preparePhoto(file: File): Promise<Prepared> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error(`${file.name} can't be read by this browser. If it's a HEIC photo, export it as JPEG first.`)
  }
  const main = await canvasBlob(bitmap, bitmap.width, bitmap.height, MAX_SIDE, 0.86)
  const thumb = await canvasBlob(bitmap, bitmap.width, bitmap.height, THUMB_SIDE, 0.8)
  bitmap.close()
  const taken = (await exifDate(file)) ?? toDateStr(new Date(file.lastModified))
  return { kind: 'photo', main: main.blob, thumb: thumb.blob, ext: 'jpg', width: main.w, height: main.h, taken_on: taken }
}

function prepareVideo(file: File): Promise<Prepared> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    const ext = (file.name.split('.').pop() || 'mp4').toLowerCase()
    const done = (thumb: Blob | null) => {
      const out: Prepared = {
        kind: 'video',
        main: file,
        thumb,
        ext,
        width: video.videoWidth || 1280,
        height: video.videoHeight || 720,
        taken_on: toDateStr(new Date(file.lastModified)),
      }
      URL.revokeObjectURL(url)
      resolve(out)
    }
    const timer = setTimeout(() => done(null), 8000)
    video.onerror = () => {
      clearTimeout(timer)
      URL.revokeObjectURL(url)
      reject(new Error(`${file.name} isn't a video this browser can play. MP4 (H.264) works everywhere.`))
    }
    video.onloadeddata = () => {
      video.currentTime = Math.min(0.6, (video.duration || 1) / 2)
    }
    video.onseeked = async () => {
      clearTimeout(timer)
      try {
        const t = await canvasBlob(video, video.videoWidth, video.videoHeight, THUMB_SIDE, 0.8)
        done(t.blob)
      } catch {
        done(null)
      }
    }
    video.src = url
  })
}

export function isMediaFile(file: File): boolean {
  return file.type.startsWith('image/') || file.type.startsWith('video/')
}

export function prepareFile(file: File): Promise<Prepared> {
  if (file.type.startsWith('video/')) return prepareVideo(file)
  return preparePhoto(file)
}
