import { readFileSync } from 'node:fs'
import { isAbsolute, resolve, win32 } from 'node:path'
import { execCwd } from '../host/exec-context.js'
import { asArray, asRecord, text } from '../contracts/dynamic.js'

import type { ImageContent } from '../ui/cards.js'

/** PNG bytes travel directly in OMP image content, without host attachment IDs. */
export function pngImage(data: Uint8Array): ImageContent {
  return {
    type: 'image',
    data: Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('base64'),
    mimeType: 'image/png',
  }
}

/** Windows / UNC paths become WSL paths only when the Node host is outside Windows. */
export function toWslPath(p: unknown): string {
  const s = String(p == null ? '' : p)
  if (!s) return s
  // Windows 宿主：D:\... 本来就是本机可用路径，转成 /mnt/d/... 反而读不到（Windows 上无此挂载）。
  if (process.platform === 'win32') return s
  if (/^[A-Za-z]:[\\/]/.test(s))
    return '/mnt/' + s[0].toLowerCase() + s.slice(2).replace(/\\/g, '/')
  const m = s.match(/^\\\\wsl\.localhost\\[^\\]+\\(.*)$/i)
  if (m) return '/' + String(m[1]).replace(/\\/g, '/')
  return s
}
/** 读本地 PNG（失败返回 null；调用方负责把 why 写进文本，不静默） */
export function readLocalPng(p: unknown): Uint8Array | null {
  const s = String(p == null ? '' : p)
  if (!s) return null
  const converted = toWslPath(s)
  const candidates = converted === s ? [s] : [converted, s]
  for (const candidate of candidates) {
    try {
      return readFileSync(
        isAbsolute(candidate) || win32.isAbsolute(candidate)
          ? candidate
          : resolve(execCwd(), candidate),
      )
    } catch {
      /* try next form */
    }
  }
  return null
}
/** Read at most max PNG artifacts into native image content; report unreadable paths. */
export function attachPaths(
  paths: readonly unknown[],
  max = 2,
): { images: ImageContent[]; used: string[]; failed: string[] } {
  const images: ImageContent[] = [],
    used: string[] = [],
    failed: string[] = []
  const seen = new Set<string>()
  for (const p of paths || []) {
    if (images.length >= max) break
    const s = String(p == null ? '' : p)
    if (!s || seen.has(s)) continue
    seen.add(s)
    const data = readLocalPng(s)
    if (!data) {
      failed.push(s + '（读不到）')
      continue
    }
    images.push(pngImage(data))
    used.push(s)
  }
  return { images, used, failed }
}

/** 从 plan 回执里收集可附图路径（≤2 张；只认常见产物字段） */
export function planImagePaths(res: unknown): string[] {
  const r = asRecord(res)
  const out: string[] = []
  const push = (x: unknown) => {
    if (typeof x === 'string') {
      out.push(x)
      return
    }
    const rec = asRecord(x)
    const s = text(rec.path) || text(rec.crop) || text(rec.out) || text(rec.file)
    if (s) out.push(s)
  }
  const images = r.images
  if (Array.isArray(images)) for (const x of images) push(x)
  else if (images && typeof images === 'object') {
    for (const k of ['overlay', 'sheet', 'crops', 'per_view']) {
      const v = (images as Record<string, unknown>)[k]
      if (Array.isArray(v)) for (const x of v) push(x)
      else if (v) push(v)
    }
  }
  for (const k of ['overlay', 'sheet', 'diff_heat', 'annotated', 'atlas', 'out']) push(r[k])
  for (const c of asArray(r.crops)) push(c)
  for (const v of asArray(r.views)) push(v)
  const overlay = asRecord(r.overlay)
  if (overlay.path) push(overlay.path)
  const sheet = asRecord(r.sheet)
  if (sheet.path) push(sheet.path)
  return out
}
