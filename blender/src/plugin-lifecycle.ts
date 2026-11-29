import type { ExtensionContext } from '@oh-my-pi/pi-coding-agent'
import type { HostContext } from './host/context.js'
import { ensureBackend, probe } from './host/backend/index.js'
import { GatewayRestartBudget } from './host/backend/restart.js'
import { captureExecContext, EXEC_CTX, type ExecContextStore } from './host/exec-context.js'

interface GatewayWatch {
  timer: NodeJS.Timeout
  sessions: Set<ExecContextStore>
  budget: GatewayRestartBudget
}

const watches = new Map<number, GatewayWatch>()

function attach(port: number, store: ExecContextStore): GatewayWatch {
  const existing = watches.get(port)
  if (existing) {
    existing.sessions.add(store)
    return existing
  }
  const sessions = new Set([store])
  const budget = new GatewayRestartBudget()
  let busy = false
  const tick = async () => {
    const next = sessions.values().next().value
    if (busy || !next) return
    busy = true
    try {
      if (await probe(port)) budget.success()
      else if (sessions.size && budget.canRestart()) {
        if (await EXEC_CTX.run(next, () => ensureBackend(port))) budget.success()
        else budget.failure()
      }
    } catch {
      budget.failure()
    } finally {
      busy = false
    }
  }
  const timer = setInterval(() => {
    void tick()
  }, 15000)
  timer.unref()
  const watch = { timer, sessions, budget }
  watches.set(port, watch)
  return watch
}

export function resetGatewayWatch(port: number): void {
  watches.get(port)?.budget.success()
}

export function registerLifecycle(api: HostContext, port: number, autoStart: boolean): void {
  if (!autoStart) return
  let active: ExecContextStore | undefined
  const stop = () => {
    const watch = watches.get(port)
    if (active && watch && watch.sessions.delete(active) && !watch.sessions.size) {
      clearInterval(watch.timer)
      watches.delete(port)
    }
    active = undefined
    // Never kill the Gateway or release a global lease: other sessions, GUI and jobs may live on.
  }
  const start = async (_event: unknown, context: ExtensionContext) => {
    stop()
    const store = captureExecContext(context)
    active = store
    const watch = attach(port, store)
    if (!watch.budget.canRestart()) return
    try {
      if (await EXEC_CTX.run(store, () => ensureBackend(port))) watch.budget.success()
      else {
        watch.budget.failure()
        context.ui.notify('Blender Gateway unavailable; use /blender doctor.', 'warning')
      }
    } catch (error) {
      watch.budget.failure()
      context.ui.notify('Blender Gateway start failed: ' + String(error), 'warning')
    }
  }
  api.on('session_start', start)
  // Only committed switches change the watchdog; a veto leaves the originating session intact.
  api.on('session_switch', start)
  api.on('session_shutdown', stop)
}
