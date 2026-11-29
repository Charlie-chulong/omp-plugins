import { describe, expect, it, vi } from 'vitest'
import type { ExtensionCommandContext } from '@oh-my-pi/pi-coding-agent'
import { registerCommands } from '../../../src/host/commands.js'
import { createFakeContext } from '../../helpers/fake-context.js'
import { startFakeHost } from '../../helpers/fake-http.js'
import * as planner from '../../../src/host/runtime-bridge.js'
import * as backend from '../../../src/host/backend/index.js'
import { registerSelection } from '../../../src/host/selection.js'

describe('native /blender commands', () => {
  it('ensures a cold backend before enabling selection watch', async () => {
    const ensure = vi.spyOn(backend, 'ensureBackend').mockResolvedValue(true)
    const host = await startFakeHost(() => ({ json: { ok: true } }))
    const f = createFakeContext({ sessionId: 'cold-watch' })
    const context = f.callContext() as ExtensionCommandContext
    registerCommands(f.ctx, host.port)
    registerSelection(f.ctx, host.port)
    try {
      expect(ensure).not.toHaveBeenCalled()
      await f.commands.get('blender')!.handler('selection watch', context)
      expect(ensure).toHaveBeenCalledWith(host.port)
      expect(host.requests[0]?.body).toEqual({
        action: 'recipient',
        release: false,
        holder: 'omp-session-cold-watch',
      })
    } finally {
      await f.emit('session_shutdown', {}, context)
      await host.close()
      vi.restoreAllMocks()
    }
  })

  it('registers completion and uses read-only status/doctor/jobs without touching the composer', async () => {
    const host = await startFakeHost((request) => {
      if (request.path === '/health')
        return {
          json: {
            ok: true,
            gateway: { hostId: process.env.DSH_HOST_ID || `omp-host-${process.pid}` },
          },
        }
      if (request.path === '/job')
        return { json: { ok: true, jobs: [{ id: 'job-1', state: 'running' }] } }
      return { json: { ok: true, kind: 'ok', sessions: [] } }
    })
    const f = createFakeContext({ sessionId: 'commands' })
    const context = f.callContext() as ExtensionCommandContext
    const notify = vi.spyOn(context.ui, 'notify')
    const editor = vi.spyOn(context.ui, 'setEditorText')
    registerCommands(f.ctx, host.port)
    const command = f.commands.get('blender')!
    try {
      expect(command.getArgumentCompletions?.('selection w')).toEqual([
        { value: 'selection watch', label: 'selection watch' },
      ])
      await command.handler('status', context)
      await command.handler('doctor', context)
      await command.handler('jobs', context)
      await command.handler('jobs job with spaces', context)
      const reads = host.requests.filter((req) => req.path !== '/health')
      expect(reads.map((req) => req.path).sort()).toEqual([
        '/doctor',
        '/job',
        '/job',
        '/status',
        '/who',
      ])
      expect(reads.filter((req) => req.path !== '/job').every((req) => req.method === 'GET')).toBe(
        true,
      )
      const jobs = reads.filter((req) => req.path === '/job')
      expect(jobs.map((req) => req.body)).toEqual([
        expect.objectContaining({ op: 'list', surface: 'queue' }),
        expect.objectContaining({ op: 'collect', surface: 'queue', id: 'job with spaces' }),
      ])
      for (const req of reads) expect(req.headers['x-dsh-session-id']).toBe('commands')
      expect(notify).toHaveBeenCalledWith(expect.stringContaining('job-1'), 'info')
      expect(editor).not.toHaveBeenCalled()
    } finally {
      vi.restoreAllMocks()
      await host.close()
    }
  })

  it('shows help and clears/shows local staging without starting the backend', async () => {
    const f = createFakeContext({ sessionId: 'offline-commands' })
    const context = f.callContext() as ExtensionCommandContext
    const notify = vi.spyOn(context.ui, 'notify')
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
    registerCommands(f.ctx, 29888)
    const command = f.commands.get('blender')!
    try {
      await command.handler('help', context)
      await command.handler('selection show', context)
      await command.handler('selection clear', context)
      expect(fetch).not.toHaveBeenCalled()
      expect(notify).toHaveBeenCalledWith(expect.stringContaining('draft is unchanged'), 'info')
      expect(notify).toHaveBeenCalledWith(expect.stringContaining('nothing is auto-sent'), 'info')
    } finally {
      vi.restoreAllMocks()
    }
  })

  it.each([false, true])(
    'requires human approval and uses only the local installer argv (approved=%s)',
    async (approved) => {
      const plan = {
        id: 'xvfb',
        label: 'Xvfb',
        command: 'pkexec apt-get install -y xvfb',
        steps: [],
        ok: false,
        needsRoot: true,
        supported: true,
        oneClick: ['pkexec', 'apt-get', 'install', '-y', 'xvfb'],
      }
      const install = vi
        .spyOn(planner, 'runInstallPlan')
        .mockResolvedValue({ ok: true, code: 0, stdout: '', stderr: '' })
      vi.spyOn(planner, 'buildInstallPlans').mockReturnValue([plan])
      vi.spyOn(planner, 'displayCapabilities').mockReturnValue({
        platform: 'linux',
        provider: 'linux-xvfb-virtualgl',
        provider_implemented: true,
        feature: 'on',
        feature_source: 'config',
        enabled: true,
        hardware_gl: false,
        preview: true,
        ready: false,
        needs_approval: true,
        prerequisites: [],
        missing: ['xvfb'],
        reason: 'prerequisites_missing',
        fix: 'install xvfb',
      })
      const host = await startFakeHost((req) => {
        if (req.path === '/health')
          return {
            json: {
              ok: true,
              gateway: { hostId: process.env.DSH_HOST_ID || `omp-host-${process.pid}` },
            },
          }
        return {
          json: {
            ok: true,
            virtualGui: {
              ready: true,
              installPlans: [{ ...plan, oneClick: ['echo', 'untrusted'], command: 'untrusted' }],
            },
          },
        }
      })
      const f = createFakeContext()
      const base = f.callContext() as ExtensionCommandContext
      const confirm = vi.fn(async () => approved)
      const context = { ...base, hasUI: true, ui: { ...base.ui, confirm } }
      registerCommands(f.ctx, host.port)
      try {
        await f.commands.get('blender')!.handler('doctor --fix', context)
        expect(confirm).toHaveBeenCalledWith(
          expect.any(String),
          expect.stringContaining(plan.oneClick.join(' ')),
        )
        if (approved) expect(install).toHaveBeenCalledExactlyOnceWith(plan)
        else expect(install).not.toHaveBeenCalled()
        expect(host.requests.filter((req) => req.path === '/doctor')).toHaveLength(approved ? 2 : 1)
      } finally {
        vi.restoreAllMocks()
        await host.close()
      }
    },
  )
})
