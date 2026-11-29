/** Native host transport and single-flight startup of its shared loopback Gateway. */
import { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { ABORT_HINT, HERE, HOSTNAME } from '../../constants.js'
import { asRecord } from '../../contracts/dynamic.js'
import { callerHeaders, execSignal, hostId } from '../exec-context.js'
import { childAlive, spawnChild } from './spawn.js'

/**
 * 端口解析（与 runtime/config.ts 同一套来源，避免两处配置漂移）：
 *   插件配置 port → DSH_BLENDER_GATEWAY_PORT / DSH_BLENDER_HTTP_PORT → $DSH_BLENDER_CONFIG
 *   → <包根>/dsh-blender.config.json → ~/.dsh/dsh-blender.config.json → 39877
 */
export function resolveHttpPort(): number {
  const env = Number(process.env.DSH_BLENDER_GATEWAY_PORT || process.env.DSH_BLENDER_HTTP_PORT)
  if (Number.isFinite(env) && env > 0) return env
  const cands = [
    process.env.DSH_BLENDER_CONFIG,
    path.join(HERE, '..', 'dsh-blender.config.json'),
    path.join(os.homedir(), '.dsh', 'dsh-blender.config.json'),
  ].filter((p): p is string => Boolean(p))
  for (const p of cands) {
    try {
      const j = asRecord(JSON.parse(readFileSync(p, 'utf8')))
      const n = Number(j.gatewayPort ?? j.httpPort)
      if (Number.isFinite(n) && n > 0) return n
    } catch {
      /* 没这个文件或不是 JSON：跳过 */
    }
  }
  return 39877
}

const starts = new Map<number, Promise<boolean>>()

export function base(port: number): string {
  return 'http://' + HOSTNAME + ':' + String(port)
}

async function gatewayState(
  port: number,
  timeoutMs: number,
): Promise<'ready' | 'offline' | 'foreign'> {
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), timeoutMs)
  try {
    const r = await fetch(base(port) + '/health', { signal: ac.signal, redirect: 'error' })
    if (!r.ok) return 'foreign'
    const body = asRecord(await r.json().catch(() => null))
    return body.ok === true && asRecord(body.gateway).hostId === hostId() ? 'ready' : 'foreign'
  } catch {
    return 'offline'
  } finally {
    clearTimeout(timer)
  }
}

export async function probe(port: number, timeoutMs = 1500): Promise<boolean> {
  return (await gatewayState(port, timeoutMs)) === 'ready'
}

async function ensure(port: number): Promise<boolean> {
  const state = await gatewayState(port, 1500)
  if (state === 'ready') return true
  if (state === 'foreign' || process.env.DSH_BLENDER_TEST_NO_SPAWN === '1') return false
  // A slow owned process may still be serving a job. Never scan, kill or reclaim a port.
  if (!childAlive(port)) spawnChild(port)
  for (let i = 0; i < 25; i++) {
    await sleep(300)
    const next = await gatewayState(port, 800)
    if (next === 'ready') return true
    if (next === 'foreign' || !childAlive(port)) return false
  }
  return false
}

/** All native sessions on this port share one pending start, including readiness polling. */
export function ensureBackend(port: number): Promise<boolean> {
  const running = starts.get(port)
  if (running) return running
  const flight = ensure(port).finally(() => starts.delete(port))
  starts.set(port, flight)
  return flight
}

/**
 * v0.9.2：合并「本插件内部超时」与「宿主 exec.signal」。
 * 两条都只影响**等待**：服务端已开始的 Blender 侧任务照旧跑完（headless/job 既有语义
 * = 客户端断连 ≠ 任务失败，按 runId 回收）。
 */
export async function withTimeout(
  path: string,
  init: RequestInit | undefined,
  timeoutMs: number,
): Promise<Response> {
  const ac = new AbortController()
  const ext = execSignal()
  let fired = false
  const timer = setTimeout(() => {
    fired = true
    ac.abort()
  }, timeoutMs)
  const signal = ext ? AbortSignal.any([ext, ac.signal]) : ac.signal
  try {
    const headers = new Headers((init && init.headers) || undefined)
    for (const [name, value] of Object.entries(callerHeaders())) headers.set(name, value)
    return await fetch(path, { ...(init || {}), headers, signal })
  } catch (e: unknown) {
    if (!fired && ext && ext.aborted) throw new Error(ABORT_HINT, { cause: e })
    throw e
  } finally {
    clearTimeout(timer)
  }
}
