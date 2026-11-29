/**
 * blender_see(mode=sequence)：在固定离屏视角上采样若干帧。
 *
 * 只做"采集"：不执行 caller 的 code、不改场景、不回落无头 worker。
 * 生成/分析归 blender_run / blender_op。
 */
import { text } from '../../contracts/dynamic.js'
import { setTimeout as sleep } from 'node:timers/promises'
import { execSignal } from '../../host/exec-context.js'
import type { ImageContent } from '../../ui/cards.js'
import { fetchView } from '../../host/http.js'
import { pngImage } from '../../utils/image.js'
import { toolError } from '../errors.js'
import { formatSequenceText } from './presenter.js'

export interface SequenceOpts {
  viewpoint: 'viewport' | 'custom'
  width: number
  height: number
  seconds: number
  fps: number
  force: boolean
  from?: string
  lookAt?: string
  lens?: number
  ortho?: boolean
  orthoScale?: number
  shading?: string
  overlays?: boolean
}

export async function executeSequence(port: number, opts: SequenceOpts): Promise<unknown> {
  const total = Math.max(1, Math.min(32, Math.round(opts.seconds * opts.fps)))
  const spec: Record<string, unknown> =
    opts.viewpoint === 'custom'
      ? {
          mode: 'viewport',
          from: opts.from,
          look_at: opts.lookAt,
          lens: opts.lens,
          ortho: opts.ortho,
          ortho_scale: opts.orthoScale,
          width: opts.width,
          height: opts.height,
          shading: opts.shading,
          overlays: opts.overlays,
        }
      : { mode: 'current', width: opts.width, height: opts.height }
  const interval = (opts.seconds * 1000) / total
  const shots: Array<{ t: number; ms: number; hash: string }> = []
  const seen = new Set<string>()
  const images: ImageContent[] = []
  const signal = execSignal()
  const started = Date.now()
  let lastError = ''
  for (let i = 0; i < total; i++) {
    signal?.throwIfAborted()
    const t0 = Date.now()
    try {
      const fv = await fetchView(port, spec)
      shots.push({ t: Date.now() - started, ms: fv.ms, hash: fv.hash })
      if (!seen.has(fv.hash) && images.length < 6) images.push(pngImage(fv.png))
      seen.add(fv.hash)
    } catch (e: unknown) {
      signal?.throwIfAborted()
      lastError = e instanceof Error ? e.message : String(e)
    }
    const spent = Date.now() - t0
    if (i < total - 1) await sleep(Math.max(0, interval - spent), undefined, { signal })
  }
  if (!shots.length)
    return toolError(
      'backend_error',
      'SEE sequence 失败 · 全部帧采集失败 · ' + text(lastError || 'unknown'),
      '先 blender_session action=status 看 Gateway/addon 状态；sequence 只走 GUI，不会降级 headless',
    )
  const textOut = formatSequenceText(opts.viewpoint, opts.seconds, opts.fps, shots, seen.size)
  return { text: textOut, images }
}
