import type { HostContext } from './context.js'
import { asArray, asRecord, text } from '../contracts/dynamic.js'
import { resetGatewayWatch } from '../plugin-lifecycle.js'
import { formatDoctor, formatStatus } from '../tools/session/presenter.js'
import { formatCollect, formatList } from '../tools/run/presenter.js'
import { captureExecContext, EXEC_CTX } from './exec-context.js'
import { base, ensureBackend, probe } from './backend/index.js'
import { backendJson, backendPost } from './http.js'
import { doctorFix } from './doctor-fix.js'
import { clearSelection, selectionStatus, stageSelection, watchSelection } from './selection.js'

const HELP = [
  '/blender status | doctor [--fix] | connect | jobs [job-id] | selection [stage|show|clear|watch|unwatch]',
  'Connect starts only the OMP Gateway. In Blender, enable the bundled extension and click Connect. Run /blender doctor, then use blender_session action=attach for GUI modeling. Use blender_run for queued work.',
  'Selection: send a snapshot from Blender, then stage it here. Only your next user message carries it; your draft is unchanged and nothing is auto-sent. Watch makes this session the exclusive recipient.',
].join('\n')
const COMPLETIONS = [
  'status',
  'doctor',
  'doctor --fix',
  'connect',
  'jobs',
  'selection',
  'selection stage',
  'selection show',
  'selection clear',
  'selection watch',
  'selection unwatch',
  'help',
]

export function registerCommands(api: HostContext, port: number): void {
  api.registerCommand('blender', {
    description: 'Blender connection, diagnostics, jobs and session-scoped selection staging',
    getArgumentCompletions: (prefix) =>
      COMPLETIONS.filter((value) => value.startsWith(prefix)).map((value) => ({
        value,
        label: value,
      })),
    handler: async (args, context) => {
      const [op = 'help', sub, ...rest] = args.trim().split(/\s+/).filter(Boolean)
      try {
        const output = await EXEC_CTX.run(captureExecContext(context), async () => {
          if (op === 'selection' && sub === 'show') {
            const snapshot = selectionStatus()
            return snapshot
              ? JSON.stringify(snapshot, null, 2)
              : 'No selection staged in this session.'
          }
          if (op === 'selection' && sub === 'clear') {
            clearSelection()
            return 'Staged selection cleared in this session; your draft is unchanged.'
          }
          if (op === 'selection' && sub === 'unwatch') return watchSelection(port, context, false)
          if (!['connect', 'status', 'doctor', 'jobs', 'selection'].includes(op)) return HELP
          if (op === 'selection' && sub && !['stage', 'watch'].includes(sub)) return HELP
          if (op === 'connect') resetGatewayWatch(port)
          const start = op === 'connect' || op === 'selection'
          if (!(await (start ? ensureBackend(port) : probe(port)))) {
            throw new Error(
              'No Gateway owned by this OMP host at ' +
                base(port) +
                '. Use /blender connect, or configure a free DSH_BLENDER_GATEWAY_PORT.',
            )
          }
          if (op === 'selection') {
            if (sub === 'watch') return watchSelection(port, context, true)
            return stageSelection(port)
          }
          if (op === 'status') {
            const [status, who] = await Promise.all([
              backendJson(port, '/status'),
              backendJson(port, '/who'),
            ])
            if (!status.ok || !who.ok)
              throw new Error(text(status.error || who.error || 'Session status unavailable.'))
            return formatStatus(status, asArray(who.sessions).map(asRecord))
          }
          if (op === 'jobs') {
            const request = sub ? { op: 'collect', id: [sub, ...rest].join(' ') } : { op: 'list' }
            const result = await backendPost(port, '/job', { surface: 'queue', ...request }, 10000)
            if (result.ok !== true)
              throw new Error(text(result.root_cause || result.error || result.code))
            return sub
              ? formatCollect(asRecord(result.job))
              : formatList(asArray(result.jobs).map(asRecord))
          }
          const doctor = await backendJson(port, '/doctor', 60000)
          if (op === 'doctor' && sub === '--fix') return doctorFix(port, context, doctor)
          return (
            (op === 'connect' ? 'Gateway connected at ' + base(port) + '.\n' : '') +
            formatDoctor(doctor)
          )
        })
        context.ui.notify(output, 'info')
      } catch (error) {
        context.ui.notify('Blender command failed: ' + String(error), 'error')
      }
    },
  })
}
