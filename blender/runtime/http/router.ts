// HTTP 路由分发：注册表匹配 → 处理器；未命中 404，处理器抛错 500。
// 匹配顺序由 routes/index.mjs 的数组顺序决定（与拆分前 if 链顺序一致）。
import type { IncomingMessage, ServerResponse } from 'node:http'
import { json } from './response.js'
import { errorDetail } from '../core/json.js'
import { callerFromRequest, runWithCaller } from './caller.js'

export interface RouteDef {
  method?: string | null
  paths?: string[]
  exact?: string
  prefix?: string
  fn: (req: IncomingMessage, res: ServerResponse, url: URL, p: string) => Promise<unknown> | unknown
}
export interface RouterDeps {
  HOST: string
  PORT: number
  ownerHostId?: () => string | undefined
  bump: (p: string) => void
  routes: RouteDef[]
}
export function createRouter(E: RouterDeps) {
  const routes = E.routes
  return async function router(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url || '/', 'http://' + E.HOST + ':' + String(E.PORT))
    const p = url.pathname
    E.bump(p)
    const claimedHost = req.headers['x-dsh-host-id']
    const ownerHost = E.ownerHostId?.()
    if (ownerHost && claimedHost !== undefined && claimedHost !== ownerHost) {
      json(res, 403, { ok: false, code: 'gateway_owner_mismatch', error: 'gateway_owner_mismatch' })
      return
    }
    try {
      for (const r of routes) {
        if (r.method && req.method !== r.method) continue
        const matched = r.paths
          ? r.paths.indexOf(p) >= 0
          : p === r.exact || (r.prefix && p.startsWith(r.prefix))
        if (!matched) continue
        await runWithCaller(callerFromRequest(req), () => r.fn(req, res, url, p))
        return
      }
      json(res, 404, { ok: false, error: 'not found', path: p })
    } catch (e) {
      json(res, 500, { ok: false, error: errorDetail(e) })
    }
  }
}
