/**
 * blender_session：GUI 会话的生命周期、归属、写权限 scope、pause 与 txn 子面。
 *
 * Gateway 进程本身由宿主管理；这个工具不暴露 launch / lease / kill 运维动作。
 */
import { BACKEND_HINT } from '../../constants.js'
import { asRecord, text } from '../../contracts/dynamic.js'
import { ensureBackend } from '../../host/backend/index.js'
import { EXEC_CTX } from '../../host/exec-context.js'
import { backendJson } from '../../host/http.js'
import { toolError } from '../errors.js'
import { gatewayFailure, isFailureBody, listSessions, sessionAction } from '../shared/session.js'
import {
  formatDoctor,
  formatSessionList,
  formatSessionResult,
  formatStatus,
  sessionHelp,
} from './presenter.js'
import { executeTxn } from './txn.js'

export const SESSION_ACTIONS = [
  'list',
  'status',
  'doctor',
  'attach',
  'claim',
  'detach',
  'release',
  'grant',
  'revoke',
  'grants',
  'pause',
  'resume',
  'mark_read',
  'presence',
  'heartbeat',
  'start',
  'stop',
  'txn',
  'help',
]

const CAMEL: Record<string, string> = {
  session_id: 'sessionId',
  instance_id: 'instanceId',
  kind: 'kind',
  grant_id: 'grantId',
  ttl_ms: 'ttlMs',
  target_agent_id: 'targetAgentId',
  target_dsh_session_id: 'targetDshSessionId',
  target_host_id: 'targetHostId',
  force: 'force',
}

function present(v: unknown): boolean {
  return v !== undefined && v !== null && String(v).trim() !== ''
}

/** scopes 接受数组、JSON 数组字符串，或逗号分隔字符串。 */
function parseScopes(raw: unknown): string[] | undefined {
  if (raw === undefined || raw === null) return undefined
  if (Array.isArray(raw)) return raw.map((x) => String(x)).filter(Boolean)
  const s = String(raw).trim()
  if (!s) return undefined
  if (s.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(s)
      if (Array.isArray(parsed)) return parsed.map((x) => String(x)).filter(Boolean)
    } catch {
      /* 不是 JSON，按逗号串处理 */
    }
  }
  return s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
}

function payloadFor(args: Record<string, unknown>): Record<string, unknown> {
  const p: Record<string, unknown> = {}
  for (const [snake, camel] of Object.entries(CAMEL)) {
    if (present(args[snake])) p[camel] = args[snake]
  }
  const scopes = parseScopes(args.scopes ?? args.scope)
  if (scopes !== undefined) p.scopes = scopes
  return p
}

const NEED_SESSION = [
  'detach',
  'release',
  'stop',
  'pause',
  'resume',
  'mark_read',
  'presence',
  'heartbeat',
  'grants',
  'grant',
  'revoke',
]

function validate(action: string, args: Record<string, unknown>): string | null {
  if (action === 'start') {
    const kind = present(args.kind) ? text(args.kind) : 'virtual-gui'
    if (kind !== 'virtual-gui')
      return 'start 只启动 virtual-gui；user-gui 由用户在 Blender 里打开并 Connect 后 action=attach'
    return null
  }
  if (NEED_SESSION.includes(action) && !present(args.session_id)) return action + ' 需要 session_id'
  if (action === 'grant' && parseScopes(args.scopes ?? args.scope) === undefined)
    return 'grant 需要 scopes（exclusive | collection:名 | prefix:名 | object:名）'
  if (action === 'revoke' && !present(args.grant_id)) return 'revoke 需要 grant_id'
  return null
}

async function statusOf(port: number): Promise<unknown> {
  const listed = await listSessions(port)
  if (!listed.ok) return listed.failure
  let body: Record<string, unknown>
  try {
    body = await backendJson(port, '/status', 20000)
  } catch (e: unknown) {
    return toolError(
      'gateway_unreachable',
      'status 失败 · ' + text(e instanceof Error ? e.message : e),
      BACKEND_HINT,
    )
  }
  if (body.ok === false && !body.readiness && !body.running)
    return toolError(
      'backend_error',
      'status 失败 · ' + text(body.error || body.raw || 'unknown'),
      '先 blender_session action=doctor 看 Gateway/addon 状态',
    )
  return { text: formatStatus(body, listed.sessions) }
}

async function doctorOf(port: number): Promise<unknown> {
  let body: Record<string, unknown>
  try {
    body = await backendJson(port, '/doctor', 60000)
  } catch (e: unknown) {
    return toolError(
      'gateway_unreachable',
      'doctor 失败 · ' + text(e instanceof Error ? e.message : e),
      BACKEND_HINT,
    )
  }
  if (body.ok === false && !body.addon && !body.checks && !body.kind && !body.error)
    return toolError('backend_error', 'doctor 失败 · ' + text(body.raw || 'unknown'), BACKEND_HINT)
  if (
    body.ok === false &&
    body.error &&
    !body.addon &&
    !body.checks &&
    !body.kind &&
    !body.root_cause
  )
    return toolError(
      'backend_error',
      'doctor 失败 · ' + text(body.error),
      'Gateway 由宿主管理：重启 OMP 插件后重试；addon 需在 Blender N 面板点 Connect',
    )
  return { text: formatDoctor(body) }
}

/** Only the native confirmation dialog can authorize minting a caller-bound token. */
async function startVirtualGui(port: number): Promise<Record<string, unknown>> {
  const payload = { kind: 'virtual-gui' }
  const first = await sessionAction(port, 'start', payload)
  if (first.code !== 'consent_required') return first
  const store = EXEC_CTX.getStore()
  const context = store?.context
  if (!context?.hasUI) return first
  const signal = store?.signal
  signal?.throwIfAborted()
  const approved = await context.ui.confirm(
    'Start a virtual Blender window?',
    'Allow this OMP session to launch a new virtual Blender GUI on this computer?',
    { signal },
  )
  signal?.throwIfAborted()
  if (approved !== true) return first
  const consent = await sessionAction(port, 'consent')
  signal?.throwIfAborted()
  if (consent.ok !== true) return consent
  if (typeof consent.consentToken !== 'string' || !consent.consentToken)
    throw new Error('Gateway did not return a one-time virtual Blender consent token')
  return sessionAction(port, 'start', { ...payload, consentToken: consent.consentToken })
}

export async function executeSession(
  port: number,
  args: Record<string, unknown>,
): Promise<unknown> {
  if (!(await ensureBackend(port)))
    return toolError(
      'backend_unreachable',
      '后端不可用（127.0.0.1:' + String(port) + '）',
      BACKEND_HINT,
    )
  const action = text(args.action).trim() || 'list'
  if (action === 'help') return { text: sessionHelp() }
  if (action === 'txn') return executeTxn(port, args)
  if (action === 'status') return statusOf(port)
  if (action === 'doctor') return doctorOf(port)
  if (action === 'list') {
    const listed = await listSessions(port)
    if (!listed.ok) return listed.failure
    return { text: formatSessionList(listed.sessions), sessions: listed.sessions }
  }
  if (!SESSION_ACTIONS.includes(action))
    return toolError(
      'invalid_params',
      '未知 blender_session action：' + action,
      'action=help 查看可用动作',
    )
  const bad = validate(action, args)
  if (bad) return toolError('invalid_params', bad, 'action=help 查看可用动作与参数')
  const body =
    action === 'start'
      ? await startVirtualGui(port)
      : await sessionAction(port, action, payloadFor(args))
  if (isFailureBody(body)) return gatewayFailure(body, 'SESSION ' + action)
  return { text: formatSessionResult(action, asRecord(body)), result: body }
}
