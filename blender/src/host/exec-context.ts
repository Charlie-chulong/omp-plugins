import { AsyncLocalStorage } from 'node:async_hooks'
import type { ExtensionContext } from '@oh-my-pi/pi-coding-agent'

/** Gateway wire names are shared with the Blender extension. Identity comes only from OMP. */
export interface CallerInfo {
  hostId: string
  dshSessionId: string
  agentId: string
  role: 'main' | 'subagent'
  parentAgentId?: string
  callId?: string
  displayName?: string
}

export interface ExecContextStore {
  signal?: AbortSignal
  context?: ExtensionContext
  caller?: CallerInfo
  holder?: string
}

export const EXEC_CTX = new AsyncLocalStorage<ExecContextStore>()

export function hostId(): string {
  return process.env.DSH_HOST_ID || 'omp-host-' + String(process.pid)
}

function nativeCaller(context: ExtensionContext, callId?: string): CallerInfo {
  const { agent, sessionManager } = context
  return {
    hostId: hostId(),
    dshSessionId: sessionManager.getSessionId(),
    agentId: agent.id,
    role: agent.kind === 'main' ? 'main' : 'subagent',
    parentAgentId: agent.parentId,
    displayName: agent.name,
    callId,
  }
}

/** Snapshot before asynchronous work: sessionManager may point at a different session later. */
export function captureExecContext(context: ExtensionContext, callId?: string): ExecContextStore {
  const caller = nativeCaller(context, callId)
  return { context, caller, holder: 'omp-session-' + caller.dshSessionId }
}

export function callerHeaders(): Record<string, string> {
  const store = EXEC_CTX.getStore()
  const caller = store?.caller ?? (store?.context && nativeCaller(store.context))
  if (!caller?.hostId || !caller.dshSessionId || !caller.agentId) {
    throw new Error('Blender Gateway access requires an identified native OMP session and agent.')
  }
  const headers: Record<string, string> = {
    'x-dsh-host-id': caller.hostId,
    'x-dsh-session-id': caller.dshSessionId,
    'x-dsh-agent-id': caller.agentId,
    'x-dsh-agent-role': caller.role,
  }
  if (caller.parentAgentId) headers['x-dsh-parent-agent-id'] = caller.parentAgentId
  if (caller.callId) headers['x-dsh-call-id'] = caller.callId
  if (caller.displayName) headers['x-dsh-display-name'] = caller.displayName
  return headers
}

export function execSignal(): AbortSignal | undefined {
  return EXEC_CTX.getStore()?.signal
}

export function execHolder(): string {
  const store = EXEC_CTX.getStore()
  const id = store?.caller?.dshSessionId ?? store?.context?.sessionManager.getSessionId()
  if (store?.holder) return store.holder
  if (!id) throw new Error('Blender session operation requires an OMP session ID.')
  return 'omp-session-' + id
}

export function execCwd(): string {
  return EXEC_CTX.getStore()?.context?.cwd ?? process.cwd()
}
